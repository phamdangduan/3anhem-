FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .
RUN npm run build

EXPOSE 8000

CMD ["sh", "-c", "if [ \"$AUTO_SEED\" = \"true\" ]; then node dist/seed/seed-demo.js; fi && npm run start:prod"]
