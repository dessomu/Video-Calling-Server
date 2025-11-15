module.exports = function setupSocket(io) {
  io.on("connection", (socket) => {
    console.log("🔗 User connected:", socket.id);
    let currentRoom = null;

    socket.on("join-room", (roomId) => {
      currentRoom = roomId;
      socket.join(roomId);
      console.log(`🟢 User ${socket.id} joined room ${roomId}`);

      console.log("👥 Current sockets in room", roomId, [
        ...(io.sockets.adapter.rooms.get(roomId) || []),
      ]);

      // get other users already in the room
      const otherUsers = [
        ...(io.sockets.adapter.rooms.get(roomId) || []),
      ].filter((id) => id !== socket.id);

      // tell the new user who’s already there
      if (otherUsers.length > 0) {
        socket.emit("existing-users", otherUsers);
      }

      // tell others that this user joined
      socket.to(roomId).emit("user-joined", socket.id);
    });

    socket.on("offer", ({ offer, roomId }) => {
      console.log(`📨 Offer received from ${socket.id} for room ${roomId}`);
      console.log("📤 Emitting offer to room:", roomId);
      socket.to(roomId).emit("offer", { offer, from: socket.id });
    });

    socket.on("answer", ({ answer, roomId }) => {
      console.log(`Answer received from ${socket.id} for room ${roomId}`);
      socket.to(roomId).emit("answer", { answer, from: socket.id });
    });

    socket.on("ice-candidate", ({ candidate, roomId }) => {
      console.log(`ice canditae ${candidate} for room ${roomId}`);
      socket.to(roomId).emit("ice-candidate", { candidate, from: socket.id });
    });

    socket.on("disconnect", () => {
      console.log(`❌ User disconnected: ${socket.id}`);
      if (currentRoom) {
        console.log(
          `📤 Emitting "user-left" for ${socket.id} to ${currentRoom}`
        );
        socket.to(currentRoom).emit("user-left", socket.id);
      }
    });
  });
};
