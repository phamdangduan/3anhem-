FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .
RUN npm run build

EXPOSE 8000

CMD ["sh", "-c", "node dist/seed/seed-demo.js && npm run start:prod"]
