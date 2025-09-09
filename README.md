# Community Chat with Mesh Networking

A resilient community chat platform designed to work with or without internet connectivity. Perfect for local communities to stay connected during internet outages or in areas with restrictive internet access.

## Features

- **Dual-Mode Operation**: Works with central server or peer-to-peer mesh networking
- **Automatic Failover**: Automatically switches to mesh mode when server is unreachable
- **Multiple Channels**: General, Emergency, Resources, News, and Mesh channels
- **Persistent Messages**: Messages are saved locally and synced when possible
- **Device-to-Device Communication**: Direct connection between devices without a server
- **Low Resource Usage**: Designed to work on various devices with minimal resources
- **Local Network Operation**: Can run entirely on a local WiFi network

## Quick Start

1. Install dependencies:
```
npm install
```

2. Start the server:
```
npm start
```

3. Access the chat:
   - Local: http://localhost:3000
   - Network: Check console output for network URLs

## Using Mesh Mode

When internet is restricted or unavailable:

1. Click "Switch to Mesh Mode" button
2. Share your Peer ID with others
3. Others can enter your ID to connect directly

See [OFFLINE_USAGE.md](OFFLINE_USAGE.md) for detailed instructions.

## Technical Details

- **Frontend**: HTML, CSS, JavaScript
- **Backend**: Node.js, Express
- **Real-time Communication**: Socket.io (server mode), PeerJS (mesh mode)
- **Data Storage**: Local file system (server), browser storage (client)

## Deployment Options

### Local Network Setup

1. Run the server on a device connected to your local network
2. Share the network URL with others on the same network

### Offline/Mesh Setup

1. Every device runs the app in mesh mode
2. Directly connect to each other using Peer IDs
3. Messages relay through the network automatically

## Contributing

Contributions to improve the application are welcome! Please feel free to submit a Pull Request.

## License

This project is open source and available under the MIT License.