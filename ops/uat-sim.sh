#!/usr/bin/env bash
# BMKG test switch for the UAT (staging only, BMKG_SIM_ENABLED=true). Run on the server in
# /root/samudra-staging. The call runs inside the backend container with its own RESEARCH_API_KEY,
# so the key is never typed or printed. Every simulation ends by itself after at most 60 minutes.
#
#   ops/uat-sim.sh wind     <beach> <km/h> [minutes]          village wind (35 = WASPADA, 50 = SIAGA)
#   ops/uat-sim.sh rain     <beach> [minutes]                 bad-weather forecast (Hujan Sedang)
#   ops/uat-sim.sh warning  [minutes] [rain]                  BMKG weather warning for Kec. Lhoknga, Aceh Besar
#                                                             (names angin kencang; "rain" = Hujan Lebat dan Petir only)
#   ops/uat-sim.sh sea      <beach> <knot> <gust knot> [minutes]   BMKG Maritim sea wind (20/28 = WASPADA, 27/35 = SIAGA)
#   ops/uat-sim.sh waves    <beach> <metres> [minutes]        BMKG Maritim wave forecast (1.4 = WASPADA, 2.8 = SIAGA)
#   ops/uat-sim.sh wavewarn <beach> <Sedang|Tinggi|Sangat Tinggi|Ekstrem> [minutes]   high-wave warning
#   ops/uat-sim.sh status                                     what is simulated now
#   ops/uat-sim.sh clear                                      end every simulation
#
# Beaches: pantai_lampuuk, pantai_lhoknga, pantai_ulee_lheue (sea values also pantai_depok, pantai_samas, …).
set -euo pipefail

case "$(pwd)" in
  *samudra-staging*) ;;
  *) echo "Run this in /root/samudra-staging (the test switch is for staging only)." >&2; exit 1 ;;
esac

call() { # method path json
  docker compose exec -T -e SIM_METHOD="$1" -e SIM_PATH="$2" -e SIM_BODY="${3:-}" backend bun -e '
    const r = await fetch("http://localhost:3000/api/research/uat/" + process.env.SIM_PATH, {
      method: process.env.SIM_METHOD,
      headers: { "X-Research-Key": process.env.RESEARCH_API_KEY ?? "", "Content-Type": "application/json" },
      body: process.env.SIM_BODY || undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.log("FAILED", r.status, JSON.stringify(j)); process.exit(1); }
    const short = { ok: j.ok, beach: j.beach, sim: j.sim ?? j.warning, covers: j.coversBeaches, weather: j.weather, marine: j.marine, warnings: j.warnings?.map((w) => `${w.event} until ${new Date(w.expires).toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta" })}`) };
    console.log(JSON.stringify(short, (k, v) => (v === undefined ? undefined : v), 1));
  '
}

min() { echo "${1:-60}"; }
cmd="${1:-}"; shift || true
case "$cmd" in
  wind)     call POST bmkg "{\"beach\":\"$1\",\"windSpeed\":$2,\"minutes\":$(min "${3:-}")}" ;;
  rain)     call POST bmkg "{\"beach\":\"$1\",\"forecast\":\"rain\",\"windSpeed\":12,\"minutes\":$(min "${2:-}")}" ;;
  warning)
    ev="Hujan Lebat disertai Petir dan Angin Kencang"; [ "${2:-}" = "rain" ] && ev="Hujan Lebat dan Petir"
    call POST bmkg/warning "{\"areaDesc\":\"Kec. Lhoknga, Kab. Aceh Besar\",\"event\":\"$ev\",\"minutes\":$(min "${1:-}")}" ;;
  sea)      call POST bmkg/marine "{\"beach\":\"$1\",\"windKt\":$2,\"gustKt\":$3,\"minutes\":$(min "${4:-}")}" ;;
  waves)    call POST bmkg/marine "{\"beach\":\"$1\",\"waveHeight\":$2,\"minutes\":$(min "${3:-}")}" ;;
  wavewarn) call POST bmkg/marine "{\"beach\":\"$1\",\"warning\":\"$2\",\"minutes\":$(min "${3:-}")}" ;;
  status)   call GET bmkg ;;
  clear)    call DELETE bmkg ;;
  *) sed -n '2,17p' "$0"; exit 1 ;;
esac
