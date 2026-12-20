{
  lib,
  stdenv,
  nodejs_24,
  pnpm,
  fetchPnpmDeps,
  pnpmConfigHook,
  makeWrapper,
}:

stdenv.mkDerivation (finalAttrs: {
  pname = "bingo";
  version = "0.1.0";

  src = lib.cleanSourceWith {
    src = ../.;
    filter =
      path: type:
      let
        baseName = baseNameOf path;
      in
      !(
        baseName == "node_modules"
        || baseName == "dist"
        || baseName == "dist-server"
        || baseName == ".direnv"
        || baseName == ".alchemy"
        || baseName == ".wrangler"
        || lib.hasPrefix ".env" baseName
        || lib.hasPrefix ".dev.vars" baseName
        || baseName == ".git"
        || baseName == "result"
        || lib.hasPrefix "bingo.db" baseName
      )
      && lib.cleanSourceFilter path type;
  };

  pnpmDeps = fetchPnpmDeps {
    inherit (finalAttrs) pname version src;
    fetcherVersion = 4;
    hash = "sha256-OTY50O5njOyBp0jhrrFgSzP+KRT4zqq8JFU85z72qr0=";
  };

  nativeBuildInputs = [
    nodejs_24
    pnpm
    pnpmConfigHook
    makeWrapper
  ];

  buildPhase = ''
    runHook preBuild
    pnpm run build
    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall

    mkdir -p $out/share/bingo $out/bin
    cp -r dist $out/share/bingo/dist
    cp -r dist-server $out/share/bingo/dist-server

    makeWrapper ${nodejs_24}/bin/node $out/bin/bingo-server \
      --add-flags "$out/share/bingo/dist-server/main.js" \
      --set-default BINGO_DIST_DIR "$out/share/bingo/dist"

    runHook postInstall
  '';

  meta = {
    description = "Arrington Christmas Bingo — Effect UI + SQLite web app";
    license = lib.licenses.mit;
    mainProgram = "bingo-server";
  };
})
