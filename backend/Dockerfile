# syntax=docker/dockerfile:1

FROM --platform=$BUILDPLATFORM golang:1.27.5-bookworm@sha256:d545147393d9f53226bb60624f0f53a6173493c9d3eb456ec800e15b9152036e AS dependencies
WORKDIR /src
RUN --mount=type=bind,source=go.mod,target=/src/go.mod \
    --mount=type=bind,source=go.sum,target=/src/go.sum \
    go mod download

FROM dependencies AS build
ARG TARGETOS
ARG TARGETARCH
RUN --network=none \
    --mount=type=bind,target=/src \
    --mount=type=cache,id=walnuts-mail-go-${TARGETOS}-${TARGETARCH},target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
    go build -mod=readonly -trimpath -ldflags='-s -w' -o /out/walnuts-mail ./cmd/walnuts-mail

FROM gcr.io/distroless/static-debian13:nonroot@sha256:8ce6dd87e9823c5b48dcfb2c8604714ccb351ce59607327bcc4957448da279b5
WORKDIR /
COPY --link --from=build --chmod=0555 /out/walnuts-mail /walnuts-mail
COPY --link --chmod=u=rwX,go=rX migrations/ /migrations/
ENTRYPOINT ["/walnuts-mail"]
CMD ["api"]
