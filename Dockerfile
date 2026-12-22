# Compiler le web sans incorporer les secrets du relais ou de la base dans JavaScript.
#
# Les arguments VITE_ deviennent des valeurs publiques dans les ressources compilées à
# l'étape build. L'étape finale contient les fichiers statiques et Caddy, sans
# environnement Node de développement ; les variables du relais sont lues séparément à
# l'exécution.
FROM node:26.12.1-bookworm-slim AS dependencies
WORKDIR /app
RUN npm install --global pnpm@12.15.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# Cette cible est réservée à la pile de test. Installer le navigateur associé au
# verrou avant de copier les scénarios permet de réutiliser cette couche quand
# seul un test change. Le navigateur tourne ensuite sous l'utilisateur node.
# Ni Chromium ni les scénarios ne passent par la branche de compilation du site.
FROM dependencies AS e2e
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN pnpm exec playwright install --with-deps --only-shell chromium
COPY tests/e2e ./tests/e2e
USER node
# Appeler l'exécutable déjà verrouillé. Une nouvelle vérification automatique
# de pnpm tenterait de réinstaller les modules de root sous un autre utilisateur,
# alors que ce conteneur n'a plus ni accès au registre ni droit d'écriture ici.
CMD ["./node_modules/.bin/playwright", "test", "--config", "tests/e2e/playwright.config.ts"]

FROM dependencies AS build
# Limiter la compilation aux entrées de TypeScript et de Vite. Même si les
# exclusions du contexte évoluent, ne pas copier la configuration locale du
# relais dans cette étape. Les ressources de public/ sont filtrées par chemin.
COPY tsconfig.json tsconfig.app.json tsconfig.node.json vite.config.ts index.html ./
COPY src ./src
COPY public ./public
ARG VITE_API_BASE_URL=/api
ARG VITE_DEMO_MODE=false
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL VITE_DEMO_MODE=$VITE_DEMO_MODE
RUN pnpm build

# Railway termine HTTPS ; Caddy sert les fichiers et relaie /api sur le réseau privé.
FROM caddy:2-alpine AS production
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
ENV PORT=8080
EXPOSE 8080
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
