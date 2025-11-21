const admin = require("./config/firebaseAdmin");

const rooms = {}; // memory store

module.exports = function setupSocket(io) {
  // 🔐 Verify Firebase ID token
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token;
      const decoded = await admin.auth().verifyIdToken(token);
      socket.data.user = { uid: decoded.uid, email: decoded.email };
      next();
    } catch (err) {
      next(new Error("invalid token"));
    }
  });

  io.on("connection", (socket) => {
    console.log("🔗 Connected:", socket.id);
    let currentRoom = null;

    socket.on("join-room", ({ roomId }) => {
      const user = socket.data.user;
      if (!user) return;
      console.log(`➡ join-room by ${user.email} (${socket.id}) → ${roomId}`);

      // 🏠 Create room if missing
      if (!rooms[roomId]) {
        rooms[roomId] = {
          owner: user.uid,
          allowed: new Set([user.uid]),
          leftUsers: new Set(), // ⭐ ADD HERE
        };
        console.log(`🏠 ${roomId} Created. Owner = ${user.email}`);
      }

      const room = rooms[roomId];

      // ⭐ CHECK IF USER IS REJOINING
      if (room.leftUsers.has(user.uid)) {
        console.log(`🔄 ${user.email} rejoined ${roomId}`);

        room.leftUsers.delete(user.uid); // stop marking them as "left"
        socket.emit("user-rejoined"); // tell client to hard refresh
      }

      // ⚠️ Prevent duplicate sockets for same user in same room
      const roomSockets = [...(io.sockets.adapter.rooms.get(roomId) || [])];
      const duplicateSocket = roomSockets.find(
        (id) => io.sockets.sockets.get(id)?.data?.user?.uid === user.uid
      );
      if (duplicateSocket) {
        console.log(
          `⚠️ ${user.email} already connected in ${roomId}, skipping duplicate.`
        );
        socket.emit("join-success", {
          role: room.owner === user.uid ? "owner" : "member",
        });
        return;
      }

      // OWNER JOIN (auto authorized)
      if (room.owner === user.uid) {
        room.allowed.add(user.uid);
        socket.join(roomId);
        currentRoom = roomId;

        const users = [...io.sockets.adapter.rooms.get(roomId)];
        console.log(users);

        socket.emit(
          "existing-users",
          users.filter((id) => id !== socket.id)
        );
        socket.emit("join-success", { role: "owner" });
        socket.to(roomId).emit("user-joined", socket.id);

        console.log(`👑 Owner (${user.email}) joined ${roomId}`);
        return;
      }

      // MEMBER ALREADY APPROVED
      if (room.allowed.has(user.uid)) {
        socket.join(roomId);
        currentRoom = roomId;

        const users = [...io.sockets.adapter.rooms.get(roomId)];
        console.log(users);

        socket.emit(
          "existing-users",
          users.filter((id) => id !== socket.id)
        );
        socket.emit("join-success", { role: "member" });
        socket.to(roomId).emit("user-joined", socket.id);

        console.log(`✔ Member ${user.email} joined ${roomId}`);
        return;
      }

      // NEW USER → ask owner for approval
      console.log(`🔔 Join request → owner of ${roomId}`);
      socket.to(roomId).emit("join-request", { user, socketId: socket.id });
      socket.emit("join-pending");
    });

    // 👍 APPROVE
    socket.on("approve-join", ({ roomId, requesterSocketId, allowUserId }) => {
      if (!rooms[roomId]) return;
      rooms[roomId].allowed.add(allowUserId);
      console.log(`👍 Approved ${allowUserId} for ${roomId}`);
      io.to(requesterSocketId).emit("join-approved");
    });

    // ❌ DENY
    socket.on("deny-join", ({ requesterSocketId }) => {
      io.to(requesterSocketId).emit("join-denied");
    });

    // 📡 WebRTC signals
    socket.on("offer", ({ offer, roomId }) =>
      socket.to(roomId).emit("offer", { offer, from: socket.id })
    );

    socket.on("answer", ({ answer, roomId }) =>
      socket.to(roomId).emit("answer", { answer, from: socket.id })
    );

    socket.on("ice-candidate", ({ candidate, roomId }) =>
      socket.to(roomId).emit("ice-candidate", { candidate, from: socket.id })
    );

    // Handle user leaving explicitly
    // socket.on("leave-room", ({ roomId }) => {
    //   console.log(`🚪 ${socket.id} left room ${roomId}`);
    //   socket.leave(roomId);
    //   // Notify everyone else in the room
    //   socket.to(roomId).emit("remote-user-left", { socketId: socket.id });
    // });

    // leave room handler
    socket.on("leave-room", ({ roomId }) => {
      const user = socket.data.user;
      if (!user) return;

      console.log(`🚪 ${socket.id} (${user.uid}) left room ${roomId}`);

      const room = rooms[roomId];
      if (!room) return;

      // ⭐ Mark the user as having left
      room.leftUsers.add(user.uid);

      socket.leave(roomId);

      // Notify peers
      socket.to(roomId).emit("remote-user-left", { socketId: socket.id });
    });

    // 📴 DISCONNECT
    // socket.on("disconnect", () => {
    //   const roomId = currentRoom;
    //   if (roomId) {
    //     socket
    //       .to(socket.currentRoomId)
    //       .emit("remote-user-left", { socketId: socket.id });
    //   }
    // });

    socket.on("disconnect", () => {
      const user = socket.data.user;
      if (!user) return;

      if (!currentRoom) return;

      const room = rooms[currentRoom];
      if (!room) return;

      console.log(
        `❌ Disconnect ${socket.id} (${user.uid}) from ${currentRoom}`
      );

      // ⭐ Mark user as left
      room.leftUsers.add(user.uid);

      // Notify others
      socket.to(currentRoom).emit("remote-user-left", { socketId: socket.id });
    });
  });
};
