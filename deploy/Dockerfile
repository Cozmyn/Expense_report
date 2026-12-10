FROM node:22-bookworm-slim AS ui
WORKDIR /src/ui
COPY ui/package*.json ./
RUN npm ci
COPY ui/ ./
# The bilingual UI regression test reads the canonical server-side legal content.
COPY server/Legal/legal-content.json /src/server/Legal/legal-content.json
RUN npm test && npm run build
FROM mcr.microsoft.com/dotnet/sdk:10.0-noble AS build
COPY deploy/install-image-dependencies.sh /tmp/install-image-dependencies.sh
RUN sed -i 's/\r$//' /tmp/install-image-dependencies.sh \
    && bash /tmp/install-image-dependencies.sh fonts-dejavu-core \
    && rm -f /tmp/install-image-dependencies.sh
WORKDIR /src
COPY server/ server/
COPY tests/ tests/
RUN dotnet restore tests/Decont.Tests.csproj && dotnet test tests/Decont.Tests.csproj -c Release
COPY --from=ui /src/server/wwwroot/ server/wwwroot/
RUN dotnet publish server/Decont.Api.csproj -c Release -o /out --no-restore
FROM mcr.microsoft.com/dotnet/aspnet:10.0-noble
USER root
COPY deploy/install-image-dependencies.sh /tmp/install-image-dependencies.sh
RUN sed -i 's/\r$//' /tmp/install-image-dependencies.sh \
    && bash /tmp/install-image-dependencies.sh fonts-dejavu-core tesseract-ocr tesseract-ocr-ron tesseract-ocr-eng tesseract-ocr-osd poppler-utils imagemagick libheif-examples \
    && rm -f /tmp/install-image-dependencies.sh
WORKDIR /app
COPY --from=build /out/ ./
RUN mkdir -p /app/.data && chown -R app:app /app
USER app
ARG BUILD_REVISION=unknown
LABEL org.opencontainers.image.revision=$BUILD_REVISION
ENV EXPENSE_BUILD_REVISION=$BUILD_REVISION
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
ENTRYPOINT ["dotnet","Decont.Api.dll"]

