cat > /opt/gpo-dashboard/backend/Dockerfile << 'EOF'
FROM node:18-alpine

WORKDIR /app

# Copy package.json
COPY package*.json ./

# Use npm install instead of npm ci
RUN npm install --omit=dev

# Copy application code
COPY . .

# Create uploads directory
RUN mkdir -p uploads

# Expose port
EXPOSE 3001

# Start the application
CMD ["node", "server.js"]
EOF
