FROM node:alpine
WORKDIR /usr/src/app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
EXPOSE 8008
CMD ["node", "notificationService.js"]
