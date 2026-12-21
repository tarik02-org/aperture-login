{
  description = "Keep signed-in Aperture browser snapshots fresh";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { nixpkgs, ... }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forSystem =
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          nodejs = pkgs.nodejs_26;
          pnpm = pkgs.pnpm_12;
          # CLIs the credential providers shell out to.
          providerTools = [
            pkgs.bitwarden-cli
            pkgs.sops
            pkgs.age
          ];

          aperture-login = pkgs.stdenv.mkDerivation (finalAttrs: {
            pname = "aperture-login";
            version = (builtins.fromJSON (builtins.readFile ./packages/aperture-login/package.json)).version;
            src = ./.;

            nativeBuildInputs = [
              nodejs
              pnpm
              pkgs.pnpmConfigHook
              pkgs.makeWrapper
            ];

            pnpmDeps = pkgs.fetchPnpmDeps {
              inherit (finalAttrs) pname version src;
              inherit pnpm;
              fetcherVersion = 4;
              hash = "sha256-/K1R7UT8ENIvBmzjTJdwxcnGPwR1JwBE17yR12E5vKk=";
            };

            buildPhase = ''
              runHook preBuild
              pnpm --filter aperture-login run pack
              runHook postBuild
            '';

            installPhase = ''
              runHook preInstall
              # The bundle carries every dependency; Node runs it as it is.
              install -Dm644 packages/aperture-login/dist/aperture-login.mjs $out/lib/aperture-login.mjs
              makeWrapper ${nodejs}/bin/node $out/bin/aperture-login \
                --add-flags $out/lib/aperture-login.mjs \
                --prefix PATH : ${pkgs.lib.makeBinPath providerTools}
              runHook postInstall
            '';

            meta = {
              description = "Keep signed-in Aperture browser snapshots fresh";
              homepage = "https://github.com/tarik02-org/aperture-login";
              license = pkgs.lib.licenses.mit;
              mainProgram = "aperture-login";
            };
          });
        in
        {
          packages.default = aperture-login;

          devShells.default = pkgs.mkShell {
            packages = [
              nodejs
              pnpm
            ]
            ++ providerTools;
          };

          formatter = pkgs.nixfmt;
        };
    in
    {
      packages = nixpkgs.lib.genAttrs systems (system: (forSystem system).packages);
      devShells = nixpkgs.lib.genAttrs systems (system: (forSystem system).devShells);
      formatter = nixpkgs.lib.genAttrs systems (system: (forSystem system).formatter);
    };
}
