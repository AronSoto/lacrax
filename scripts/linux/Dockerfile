# The Linux of pnpm test:linux: the Ubuntu of GitHub, with what CI installs there
FROM ubuntu:24.04
COPY packages.txt /
RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates curl git nodejs $(cat /packages.txt) \
  && rm -rf /var/lib/apt/lists/*

# Not as root: for it no file is closed, and the tests that close one would prove nothing
RUN useradd --create-home lacrax
USER lacrax
WORKDIR /home/lacrax
ENV PATH=/home/lacrax/.cargo/bin:$PATH CARGO_TARGET_DIR=/home/lacrax/target
ARG RUST
RUN curl --proto '=https' --fail --silent --show-error https://sh.rustup.rs \
  | sh -s -- -y --profile minimal --component clippy,rustfmt --default-toolchain "$RUST"
# The volumes start as these folders are, and with their owner
RUN mkdir -p target .cargo/registry
