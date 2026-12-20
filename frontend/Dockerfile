# Builds musict, then serves the result with nginx. From the repo root:
#   docker build -t musict frontend
#   docker run --rm -p 8080:8080 musict      then open http://localhost:8080

# Stage 1: build the app. Only its dist/ folder is kept.
FROM node:24-alpine AS build
WORKDIR /app
# Dependencies first: Docker reuses this step until package*.json change.
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Self-hosted copies shouldn't report visits to the public site's analytics.
RUN sed -i '/cloudflareinsights/d' index.html
# _headers is Cloudflare's format; nginx.conf does that job here.
RUN npm run build && rm dist/_headers

# Stage 2: the image people run. No Node, no source code, and nginx doesn't run as root.
FROM nginxinc/nginx-unprivileged:stable-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
