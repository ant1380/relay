FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY index.js ./
ENV PORT=8080
EXPOSE 8080
USER 65534
CMD ["node", "index.js"]
