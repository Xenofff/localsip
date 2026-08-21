FROM node:20-alpine

WORKDIR /app

RUN apk add --no-cache python3 make g++ gcc sqlite-dev

COPY package*.json ./
RUN npm install --no-audit --no-fund

COPY . .

EXPOSE 3000

CMD ["node", "server.js"]
