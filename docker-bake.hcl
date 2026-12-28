variable "REGISTRY" {
  default = "ghcr.io"
}

variable "REPO" {
  default = "walnuts1018/postfix-jmap"
}

variable "RELEASE_TAG" {
  default = "dev"
}

variable "REVISION" {
  default = "unknown"
}

variable "ARCH_KEY" {
  default = "linux-amd64"
}

variable "PLATFORM" {
  default = "linux/amd64"
}

variable "PUSH" {
  default = false
}

group "default" {
  targets = [
    "backend",
    "frontend",
  ]
}

target "_common" {
  context   = "."
  platforms = [PLATFORM]
  labels = {
    "org.opencontainers.image.source"   = "https://github.com/${REPO}"
    "org.opencontainers.image.revision" = REVISION
    "org.opencontainers.image.version"  = RELEASE_TAG
  }
}

target "backend" {
  inherits   = ["_common"]
  dockerfile = "Dockerfile.backend"
  target     = "runner"
  output = [
    PUSH ? "type=image,name=${REGISTRY}/${REPO}/backend,push-by-digest=true,name-canonical=true,push=true,compression=zstd" : "type=cacheonly"
  ]
  cache-from = [
    "type=gha,version=2,scope=backend-${ARCH_KEY},timeout=10m"
  ]
  cache-to = [
    "type=gha,version=2,mode=max,scope=backend-${ARCH_KEY},ignore-error=true,timeout=10m"
  ]
}

target "frontend" {
  inherits   = ["_common"]
  dockerfile = "Dockerfile.frontend"
  target     = "runner"
  output = [
    PUSH ? "type=image,name=${REGISTRY}/${REPO}/frontend,push-by-digest=true,name-canonical=true,push=true,compression=zstd" : "type=cacheonly"
  ]
  cache-from = [
    "type=gha,version=2,scope=frontend-${ARCH_KEY},timeout=10m"
  ]
  cache-to = [
    "type=gha,version=2,mode=max,scope=frontend-${ARCH_KEY},ignore-error=true,timeout=10m"
  ]
}
