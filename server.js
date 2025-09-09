const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');
const fs = require('fs');
const os = require('os');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

// Create data directory for message persistence
const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR);
}

// Path for persisted messages
const MESSAGES_FILE = path.join(DATA_DIR, 'messages.json');

// Serve static files from public directory
app.use(express.static(path.join(__dirname, 'public')));

// Store messages and users in memory
let messages = {
    general: [],
    emergency: [],
    resources: [],
    news: [],
    mesh: []
};

// Load persisted messages if they exist
try {
    if (fs.existsSync(MESSAGES_FILE)) {
        const data = fs.readFileSync(MESSAGES_FILE, 'utf8');
        const savedMessages = JSON.parse(data);
        messages = savedMessages;
        console.log('✅ Loaded saved messages from file');
    }
} catch (error) {
    console.error('Error loading saved messages:', error);
}

// Save messages periodically (every minute)
setInterval(() => {
    try {
        fs.writeFileSync(MESSAGES_FILE, JSON.stringify(messages), 'utf8');
        console.log('📝 Messages saved to file');
    } catch (error) {
        console.error('Error saving messages:', error);
    }
}, 60000);

let connectedUsers = new Map();

// Handle socket connections
io.on('connection', (socket) => {
    console.log('New user connected:', socket.id);
    
    // Send current user count
    socket.emit('userCount', connectedUsers.size);
    
    // Send message history for all channels
    Object.keys(messages).forEach(channel => {
        const recentMessages = messages[channel].slice(-20); // Last 20 messages
        socket.emit('messageHistory', { channel, messages: recentMessages });
    });
    
    // Handle user joining
    socket.on('userJoin', (userData) => {
        const user = {
            id: socket.id,
            username: userData.username,
            joinTime: new Date()
        };
        
        connectedUsers.set(socket.id, user);
        
        // Broadcast user joined
        io.emit('userJoined', {
            username: userData.username,
            userCount: connectedUsers.size
        });
        
        // Send system message
        const systemMessage = {
            id: Date.now(),
            username: 'System',
            content: `${userData.username} joined the chat`,
            channel: 'general',
            timestamp: new Date(),
            isSystem: true
        };
        
        messages.general.push(systemMessage);
        io.emit('newMessage', systemMessage);
        
        console.log(`${userData.username} joined. Total users: ${connectedUsers.size}`);
    });
    
    // Handle new messages
    socket.on('sendMessage', (messageData) => {
        const user = connectedUsers.get(socket.id);
        if (!user) return;
        
        const message = {
            id: Date.now() + Math.random(), // Ensure unique ID
            username: user.username,
            content: messageData.content,
            channel: messageData.channel,
            timestamp: new Date(),
            userId: socket.id,
            isSystem: false
        };
        
        // Store message in appropriate channel
        if (messages[messageData.channel]) {
            messages[messageData.channel].push(message);
            
            // Keep only last 100 messages per channel to save memory
            if (messages[messageData.channel].length > 100) {
                messages[messageData.channel] = messages[messageData.channel].slice(-100);
            }
        }
        
        // Broadcast message to all connected clients
        io.emit('newMessage', message);
        
        // Log emergency messages
        if (messageData.channel === 'emergency') {
            console.log(`🚨 EMERGENCY MESSAGE from ${user.username}: ${messageData.content}`);
        } else {
            console.log(`Message from ${user.username} in #${messageData.channel}: ${messageData.content}`);
        }
    });
    
    // Handle request for message history of specific channel
    socket.on('requestHistory', (channel) => {
        if (messages[channel]) {
            socket.emit('messageHistory', { 
                channel, 
                messages: messages[channel].slice(-50) // Last 50 messages
            });
        }
    });
    
    // Handle user disconnection
    socket.on('disconnect', () => {
        const user = connectedUsers.get(socket.id);
        if (user) {
            connectedUsers.delete(socket.id);
            
            // Broadcast user left
            io.emit('userLeft', {
                username: user.username,
                userCount: connectedUsers.size
            });
            
            // Send system message
            const systemMessage = {
                id: Date.now(),
                username: 'System',
                content: `${user.username} left the chat`,
                channel: 'general',
                timestamp: new Date(),
                isSystem: true
            };
            
            messages.general.push(systemMessage);
            io.emit('newMessage', systemMessage);
            
            console.log(`${user.username} left. Total users: ${connectedUsers.size}`);
        }
    });
    
    // Handle typing indicators
    socket.on('typing', (data) => {
        const user = connectedUsers.get(socket.id);
        if (user) {
            socket.broadcast.emit('userTyping', {
                username: user.username,
                channel: data.channel
            });
        }
    });
    
    socket.on('stopTyping', (data) => {
        const user = connectedUsers.get(socket.id);
        if (user) {
            socket.broadcast.emit('userStoppedTyping', {
                username: user.username,
                channel: data.channel
            });
        }
    });
    
    // Handle keep-alive pings
    socket.on('ping', () => {
        socket.emit('pong');
    });
});

// Error handling
server.on('error', (err) => {
    console.error('Server error:', err);
});

// Get all available local IP addresses
function getAllLocalIPs() {
    const interfaces = os.networkInterfaces();
    const addresses = [];
    
    for (const name of Object.keys(interfaces)) {
        for (const net of interfaces[name]) {
            // Skip internal and non-IPv4 addresses
            if (net.family === 'IPv4' && !net.internal) {
                addresses.push(net.address);
            }
        }
    }
    
    return addresses;
}

// Start server
const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0'; // Listen on all network interfaces

server.listen(PORT, HOST, () => {
    const localIPs = getAllLocalIPs();
    console.log('\n🚀 Community Chat Server Started!');
    console.log('=====================================');
    console.log(`Local Access: http://localhost:${PORT}`);
    
    if (localIPs.length > 0) {
        console.log('\nNetwork Access Options:');
        localIPs.forEach(ip => {
            console.log(`http://${ip}:${PORT}`);
        });
    } else {
        console.log(`\nNetwork Access: Not available - No network interfaces found`);
    }
    
    console.log('=====================================');
    console.log('📱 Share this with your community:');
    console.log(`   1. Connect to the same WiFi/local network`);
    console.log(`   2. Open browser and go to one of the above URLs`);
    console.log(`   3. Enter your name and start chatting!`);
    console.log('\n🔄 For off-grid mesh networking:');
    console.log(`   1. Click "Switch to Mesh Mode" in the chat`);
    console.log(`   2. Share your Peer ID with others nearby`);
    console.log(`   3. Connect directly device-to-device`);
    console.log('=====================================');
    console.log('💡 Press Ctrl+C to stop the server\n');
});

// Graceful shutdown
process.on('SIGINT', () => {
    console.log('\n🛑 Shutting down server...');
    
    // Save messages before shutting down
    try {
        fs.writeFileSync(MESSAGES_FILE, JSON.stringify(messages), 'utf8');
        console.log('📝 Messages saved to file');
    } catch (error) {
        console.error('Error saving messages during shutdown:', error);
    }
    
    // Notify all users
    io.emit('serverShutdown', { message: 'Server is shutting down' });
    
    server.close(() => {
        console.log('✅ Server stopped gracefully');
        process.exit(0);
    });
});

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception:', err);
    process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
    process.exit(1);
});
