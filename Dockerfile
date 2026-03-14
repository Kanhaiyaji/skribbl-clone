FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
COPY server/package*.json ./server/

RUN npm run install:server

COPY . .

ENV NODE_ENV=production
EXPOSE 3000

CMD ["npm", "start"]
