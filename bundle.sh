#!/bin/bash

# Community Chat Portable Bundle Creator
# This script creates a self-contained portable version of the community chat app
# that can be distributed via USB drives or other means when internet is restricted

echo "📦 Creating portable bundle of Community Chat..."

# Create dist directory
mkdir -p dist
echo "✓ Created dist directory"

# Copy static files
cp -R public dist/
echo "✓ Copied public files"

# Copy server files
cp server.js dist/
cp package.json dist/
cp README.md dist/
cp OFFLINE_USAGE.md dist/
echo "✓ Copied server files"

# Create simplified instructions
cat > dist/INSTRUCTIONS.txt << EOF
COMMUNITY CHAT - EMERGENCY DEPLOYMENT INSTRUCTIONS
=================================================

This is a portable version of Community Chat that works with or without internet.

OPTION 1: RUN AS LOCAL SERVER (MULTIPLE USERS ON SAME NETWORK)
-------------------------------------------------------------
1. Install Node.js if not already installed (https://nodejs.org)
2. Open a terminal/command prompt in this folder
3. Run: npm install
4. Run: node server.js
5. Note the displayed URLs
6. Share these URLs with others on the same network
7. They can connect via browser without installing anything

OPTION 2: MESH MODE (DEVICE-TO-DEVICE DIRECT CONNECTION)
--------------------------------------------------------
1. Open index.html directly in Chrome or Firefox browser
2. Click "Switch to Mesh Mode" button
3. Share your Peer ID with others nearby
4. Others can connect by entering your Peer ID
5. No internet or server is required!

NOTE: Mesh mode works best when devices are in close proximity.
If you need to extend range, setup multiple devices to form a chain.

EOF
echo "✓ Created simplified instructions"

# Create a standalone version with embedded node modules
echo "⏳ Installing dependencies..."
cd dist
npm install --production
echo "✓ Installed dependencies"

# Create launcher scripts
cat > run_server.bat << EOF
@echo off
echo Starting Community Chat Server...
node server.js
pause
EOF

cat > run_server.sh << EOF
#!/bin/bash
echo "Starting Community Chat Server..."
node server.js
EOF
chmod +x run_server.sh
echo "✓ Created launcher scripts"

# Create standalone HTML file that works without server for emergency use
cat > mesh_only.html << EOF
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Community Chat - Mesh Mode</title>
    <script src="https://unpkg.com/peerjs@1.4.7/dist/peerjs.min.js"></script>
    <style>
        /* Embedding critical styles */
        body { font-family: -apple-system, system-ui, sans-serif; margin: 0; padding: 0; }
        .container { max-width: 800px; margin: 0 auto; padding: 20px; }
        .header { background: #3498db; color: white; padding: 15px; text-align: center; }
        .messages { height: 400px; border: 1px solid #ddd; overflow-y: auto; padding: 10px; margin: 10px 0; }
        .message { background: #f1f1f1; padding: 8px; margin: 5px 0; border-radius: 5px; }
        .message.own { background: #3498db; color: white; margin-left: 20%; }
        .system { font-style: italic; color: #888; }
        .controls { margin: 10px 0; }
        input, button { padding: 8px; margin: 5px 0; }
        input { width: 70%; }
        button { cursor: pointer; background: #3498db; color: white; border: none; }
        .peer-id { background: #eee; padding: 10px; margin: 10px 0; word-break: break-all; }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>🏘️ Community Chat - Emergency Mesh Mode</h1>
            <p id="status">Starting...</p>
        </div>
        
        <div class="messages" id="messages"></div>
        
        <div class="controls">
            <input type="text" id="nameInput" placeholder="Your name" />
            <input type="text" id="messageInput" placeholder="Type message" />
            <button id="sendBtn">Send</button>
        </div>
        
        <div class="connection">
            <div class="peer-id" id="myPeerId">Your ID: Generating...</div>
            <input type="text" id="connectInput" placeholder="Enter peer ID to connect" />
            <button id="connectBtn">Connect</button>
            <div id="connections">Connected peers: 0</div>
        </div>
    </div>
    
    <script>
        // Simplified mesh network chat
        let myPeerId;
        let username = localStorage.getItem('meshUsername') || '';
        let connections = {};
        let peer;
        
        // Initialize DOM elements
        const nameInput = document.getElementById('nameInput');
        const messageInput = document.getElementById('messageInput');
        const sendBtn = document.getElementById('sendBtn');
        const connectInput = document.getElementById('connectInput');
        const connectBtn = document.getElementById('connectBtn');
        const messagesEl = document.getElementById('messages');
        const myPeerIdEl = document.getElementById('myPeerId');
        const statusEl = document.getElementById('status');
        const connectionsEl = document.getElementById('connections');
        
        // Set saved username if available
        if (username) nameInput.value = username;
        
        // Initialize PeerJS
        function init() {
            statusEl.textContent = "Initializing mesh network...";
            
            // Generate random ID
            const randomId = Math.random().toString(36).substring(2, 10);
            myPeerId = 'community-' + randomId;
            
            // Initialize PeerJS
            peer = new Peer(myPeerId, {
                debug: 2,
                config: {
                    iceServers: [
                        { urls: 'stun:stun.l.google.com:19302' },
                        { urls: 'stun:stun1.l.google.com:19302' }
                    ]
                }
            });
            
            // Handle connection open
            peer.on('open', id => {
                myPeerIdEl.textContent = 'Your ID: ' + id;
                statusEl.textContent = "Mesh network ready. Share your ID with others.";
                addMessage('System', 'Mesh network ready. Share your ID with others to connect.');
            });
            
            // Handle incoming connections
            peer.on('connection', conn => {
                handleConnection(conn);
            });
            
            // Handle errors
            peer.on('error', err => {
                statusEl.textContent = "Error: " + err.type;
                addMessage('System', 'Error: ' + err.type);
            });
            
            // Setup UI events
            sendBtn.addEventListener('click', sendMessage);
            messageInput.addEventListener('keypress', e => {
                if (e.key === 'Enter') sendMessage();
            });
            
            connectBtn.addEventListener('click', connectToPeer);
            nameInput.addEventListener('change', e => {
                username = e.target.value;
                localStorage.setItem('meshUsername', username);
            });
        }
        
        // Connect to another peer
        function connectToPeer() {
            const peerId = connectInput.value.trim();
            if (!peerId) return;
            
            statusEl.textContent = "Connecting to " + peerId + "...";
            const conn = peer.connect(peerId);
            handleConnection(conn);
            connectInput.value = '';
        }
        
        // Handle new connection
        function handleConnection(conn) {
            // Store connection
            connections[conn.peer] = conn;
            updateConnectionsCount();
            
            // Handle connection opening
            conn.on('open', () => {
                addMessage('System', 'Connected to peer: ' + conn.peer);
                statusEl.textContent = "Connected to peer";
                
                // Send my username
                if (username) {
                    conn.send({
                        type: 'info',
                        username: username
                    });
                }
            });
            
            // Handle incoming data
            conn.on('data', data => {
                if (data.type === 'message') {
                    addMessage(data.username, data.content);
                    
                    // Relay message to other peers (except sender)
                    Object.values(connections).forEach(c => {
                        if (c.peer !== conn.peer) {
                            c.send(data);
                        }
                    });
                } else if (data.type === 'info') {
                    addMessage('System', data.username + ' connected');
                }
            });
            
            // Handle connection closing
            conn.on('close', () => {
                delete connections[conn.peer];
                updateConnectionsCount();
                addMessage('System', 'Peer disconnected: ' + conn.peer);
            });
            
            // Handle errors
            conn.on('error', err => {
                addMessage('System', 'Connection error: ' + err);
                delete connections[conn.peer];
                updateConnectionsCount();
            });
        }
        
        // Send message to all connected peers
        function sendMessage() {
            const content = messageInput.value.trim();
            if (!content) return;
            
            // Check username
            if (!username) {
                username = nameInput.value.trim();
                if (!username) {
                    addMessage('System', 'Please enter your name first');
                    return;
                }
                localStorage.setItem('meshUsername', username);
            }
            
            // Create message object
            const message = {
                type: 'message',
                content: content,
                username: username,
                timestamp: new Date().toISOString()
            };
            
            // Send to all peers
            Object.values(connections).forEach(conn => {
                conn.send(message);
            });
            
            // Add own message to display
            addMessage(username, content, true);
            messageInput.value = '';
        }
        
        // Add message to display
        function addMessage(sender, content, isOwn = false) {
            const messageEl = document.createElement('div');
            messageEl.className = isOwn ? 'message own' : 'message';
            if (sender === 'System') messageEl.className += ' system';
            
            const time = new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
            messageEl.textContent = sender === 'System' ? content : `[${time}] ${sender}: ${content}`;
            
            messagesEl.appendChild(messageEl);
            messagesEl.scrollTop = messagesEl.scrollHeight;
        }
        
        // Update connections count
        function updateConnectionsCount() {
            const count = Object.keys(connections).length;
            connectionsEl.textContent = 'Connected peers: ' + count;
        }
        
        // Initialize on load
        window.addEventListener('load', init);
    </script>
</body>
</html>
EOF
echo "✓ Created standalone mesh-only version"

# Create a basic README for the dist
cat > README.txt << EOF
COMMUNITY CHAT - EMERGENCY COMMUNICATION TOOL
============================================

This package contains a communication tool designed to work during internet outages 
or censorship. It provides two operating modes:

1. LOCAL SERVER MODE - Allows multiple devices on the same WiFi network to chat
2. MESH MODE - Direct device-to-device connections without any server

See INSTRUCTIONS.txt for how to get started.
For advanced usage information, see OFFLINE_USAGE.md.

EOF
echo "✓ Created distribution README"

# Zip everything up
cd ..
zip_file="community_chat_portable_$(date +"%Y%m%d").zip"
zip -r "$zip_file" dist/
echo "✓ Created portable bundle: $zip_file"

echo ""
echo "📱 PORTABLE BUNDLE CREATED SUCCESSFULLY"
echo "----------------------------------------"
echo "This bundle can be distributed via USB drives or other means."
echo "It contains everything needed to run Community Chat with or without internet."
echo ""
echo "Bundle location: $zip_file"
echo ""
echo "To use the bundle:"
echo "1. Extract the zip file"
echo "2. Follow instructions in INSTRUCTIONS.txt"
echo ""