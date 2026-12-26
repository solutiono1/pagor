FROM golang:1.24-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
COPY internal ./internal
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /pagor ./cmd/pagor

# Includes CA certificates, needed for Supabase, Google and Electrum over TLS.
FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /app
COPY --from=build /pagor ./pagor
COPY web ./web
ENTRYPOINT ["./pagor"]
