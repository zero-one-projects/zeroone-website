FROM node:22-alpine

WORKDIR /app

ENV NODE_ENV=production

COPY package*.json ./
COPY apps/api/package*.json apps/api/

RUN npm ci --omit=dev --workspace apps/api --include-workspace-root=false

COPY apps/api apps/api
COPY apps/web/src/content/companyIdentity.json apps/web/src/content/companyIdentity.json
COPY apps/web/src/utils/financeRecordFilters.mjs apps/web/src/utils/financeRecordFilters.mjs
COPY apps/web/src/utils/developmentTerms.mjs apps/web/src/utils/developmentTerms.mjs
COPY apps/web/src/utils/businessModels.mjs apps/web/src/utils/businessModels.mjs
COPY apps/web/src/utils/quotationListStatus.mjs apps/web/src/utils/quotationListStatus.mjs
COPY apps/web/src/utils/payoutExpenseDeductions.mjs apps/web/src/utils/payoutExpenseDeductions.mjs
COPY apps/web/src/utils/payoutShares.mjs apps/web/src/utils/payoutShares.mjs
COPY apps/web/src/utils/projectExtras.mjs apps/web/src/utils/projectExtras.mjs
COPY apps/web/src/utils/projectServiceDates.mjs apps/web/src/utils/projectServiceDates.mjs

WORKDIR /app/apps/api

EXPOSE 4000

CMD ["npm", "start"]
