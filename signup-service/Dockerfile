RUN apk add --no-cache docker-cli

WORKDIR /app
COPY package.json .
RUN npm install --production
COPY . .

EXPOSE 3000
CMD ["npm", "start"]
