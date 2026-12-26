# Development image only. The Workers runtime needs glibc, so not Alpine.
FROM node:24-bookworm

RUN corepack enable
WORKDIR /workspace

# Named volumes copy the owner of the folder they cover, so create each one as the
# non-root user. Otherwise Docker creates them as root and the install fails.
RUN mkdir -p /home/node/.local/share/pnpm .turbo node_modules \
    apps/api/node_modules apps/api/.wrangler apps/api/.turbo \
    apps/chat/node_modules apps/chat/dist apps/chat/.turbo \
    apps/admin/node_modules apps/admin/dist apps/admin/.wrangler apps/admin/.turbo \
    packages/config/node_modules packages/db/node_modules \
    packages/shared/node_modules packages/ui/node_modules \
  && chown -R node:node /home/node /workspace

USER node
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CI=1
CMD ["sh", "-c", "pnpm install --frozen-lockfile && pnpm run dev"]
