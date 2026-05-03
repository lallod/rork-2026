#!/bin/bash
cd /home/runner/workspace/expo

# Start Expo web in background
npx expo start --web --host localhost --port 8081 &
EXPO_PID=$!

# Wait for Metro to be ready
echo "Waiting for Metro to start on port 8081..."
for i in $(seq 1 60); do
  if curl -s -o /dev/null -m 2 http://localhost:8081/status 2>/dev/null; then
    echo "Metro is ready!"
    break
  fi
  sleep 2
done

# Start proxy
echo "Starting proxy on port 5000..."
node /home/runner/workspace/expo/proxy.js &

# Wait for both processes
wait $EXPO_PID
