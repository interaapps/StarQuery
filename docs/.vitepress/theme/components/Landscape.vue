<script setup lang="ts">
defineProps<{ night?: boolean }>()

// Subdivide each ridgeline with the same small variations on the server and client.
type Point = [number, number]
function ridge(points: Point[]) {
  function edge([x, y]: Point, [end, height]: Point): string {
    if (end - x < 5) return `L${end} ${height}`
    const mid = Math.floor((x + end) / 2)
    const offset = Math.sin(mid * 31 + height) * Math.min(5, (end - x) / 4)
    const peak: Point = [mid, Math.round((y + height) / 2 + offset)]
    return edge([x, y], peak) + edge(peak, [end, height])
  }
  return 'M0 540' + points.map((point, i) => i ? edge(points[i - 1], point) : 'V' + point[1]).join('') + 'V540Z'
}

const peaks = ridge([[0,145],[45,117],[58,120],[122,66],[146,82],[168,117],[180,113],[235,165],[262,154],[314,189],[349,160],[431,208],[512,176],[625,241],[1031,218],[1082,194],[1101,196],[1170,146],[1210,171],[1304,111],[1329,124],[1389,77],[1440,107]])
const hills = ridge([[0,165],[40,194],[91,168],[126,188],[150,178],[206,206],[282,192],[388,231],[521,207],[710,270],[946,243],[1030,210],[1070,224],[1139,182],[1204,220],[1298,175],[1325,178],[1405,148],[1440,158]])
const valley = ridge([[0,191],[70,215],[115,206],[184,236],[227,227],[368,273],[911,300],[1080,253],[1190,232],[1210,221],[1230,227],[1342,194],[1440,179]])
const banks = ridge([[0,235],[127,282],[180,287],[405,346],[1032,346],[1127,299],[1235,269],[1284,265],[1350,231],[1440,212]])

const trees = Array.from({ length: 44 }, (_, i) => ({
  x: i * 10,
  height: Math.round(30 + 68 * (Math.cos(i * 42) + 1) / 2),
  y: Math.round(384 + i * 3 + 9 * Math.sin(i / 3)),
}))
</script>

<template>
  <div class="landscape" :class="{ night }" aria-hidden="true">
    <div class="sun" />
    <svg viewBox="0 0 1440 540" preserveAspectRatio="none">
      <defs>
        <path id="pine" d="M0 0l-2 17 1-1-4 12 3-2-5 14 4-2-7 14 5-2-7 14 6-2-9 16 6-2-8 15 15-3v12h4V88l15 3-9-15 6 2-8-16 6 2-8-15 5 3-6-15 4 3-5-14 3 2-4-12 1 1z" />
        <path id="spark" d="M0-8Q.5-.5 6 0Q.5.5 0 8Q-.5.5-6 0Q-.5-.5 0-8" />
        <g id="forest">
          <path d="M0 367q95 42 150 44l290 92v40H0Z" />
          <use v-for="tree in trees" :key="tree.x" href="#pine"
            :transform="`translate(${tree.x} ${tree.y - tree.height}) scale(${tree.height / 100})`" />
        </g>
      </defs>
      <g class="stars" fill="#fff5e3">
        <use v-for="(x, i) in [36,165,216,315,971,1125,1190,1317,1421]" :key="x" href="#spark" :x="x" :y="12 + (i*37) % 97" />
        <circle v-for="i in 60" :key="i" :cx="(i*311)%1440" :cy="(i*i*73)%170" :r="i%3/2+.5" />
      </g>
      <g class="clouds">
        <path d="M0 92l47-1 35-6 35 6 59 2-41 3H0M1050 113l76-4 28-4 47 5 35 3zM1253 88l51-4 15-3 62 6zM1082 132l112-5 40 4 54 1zM136 136l57-5 35 3 92 2z" />
      </g>
      <path :d="peaks" fill="var(--peak)" />
      <path fill="var(--snow)" d="M122 66l-10 26-15 6-9 24-19 8-21 25 12-29 28-32 19-16zM122 66l26 22 17 30-22-17 1 14-13-21-9 7 5-14zM262 154l-13 22-24 14 9-16zM349 160l-12 24-40 24zM1389 77l-8 26-25 16-8 21-40 32 30-50zM1389 77l28 22 11 22-21-20-5 4zM1304 111l-9 24-14 4-17 19-39 16zM1170 146l-7 16-14 1-33 26z" />
      <path :d="hills" fill="var(--hill)" />
      <path :d="valley" fill="var(--valley)" />
      <path :d="banks" fill="var(--bank)" />
      <g v-if="night" fill="var(--bank)" transform="translate(1324 245)">
        <path d="M-28 3v-40h56V3M-29-40a29 29 0 0 1 58 0zM-23-58l-23-22 8-8 26 20zM-33-36h66v3h-66z" />
        <path d="M-19-27h4v8h-4zm10 0h4v8h-4zm10 0h4v8H1z" fill="#ffd7a3" />
      </g>
      <g v-else fill="none" stroke="var(--bank)" stroke-width="1.7" stroke-linecap="round">
        <path d="M209 58q7-1 12 5 3-8 11-9m4-15q5-1 9 3 3-6 8-6m1 28q5 0 8 4 3-5 8-6" />
      </g>
      <g fill="var(--woods)">
        <use href="#forest" transform="translate(0 26) scale(.92 .76)" />
        <use href="#forest" transform="translate(1440 -6) scale(-1 .76)" />
      </g>
      <g fill="var(--front)">
        <use href="#forest" transform="translate(0 10) scale(1.3 1.15)" />
        <use href="#forest" transform="translate(1440 3) scale(-1.05 1.06)" />
        <path d="M0 403L535 493H900L1440 374V540H0Z" />
      </g>
    </svg>
  </div>
</template>

<style scoped>
.landscape {
  --peak: #f3b4af;
  --snow: #ffddc3;
  --hill: #e48d96;
  --valley: #c7617c;
  --bank: #9c3d61;
  --woods: #732846;
  --front: #391931;
  position: absolute;
  inset: auto 0 0;
  height: 100%;
  background: linear-gradient(transparent, #ffdbbb 36%, #f9b294 78%);
  pointer-events: none;
  overflow: hidden;
}
.landscape svg { position: absolute; width: 100%; height: 100%; }
.landscape::after {
  content: '';
  position: absolute;
  inset: 0;
  opacity: .14;
  background: url("data:image/svg+xml,%3Csvg viewBox='0 0 160 160' width='160' height='160' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='grain'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Cpath fill='%23fff' filter='url(%23grain)' d='M0 0h160v160H0z'/%3E%3C/svg%3E");
  mask-image: linear-gradient(transparent, black 35%);
}
.sun {
  position: absolute;
  left: 86%;
  top: 17%;
  width: clamp(72px, 8vw, 130px);
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: #fffce7;
  box-shadow: 0 0 70px 18px #ffefbecc;
}
.stars { display: none; mask-image: linear-gradient(90deg, black 14%, transparent 28% 72%, black 86%); }
.clouds { fill: #fff9e6; opacity: .65; }
.night, .dark .landscape {
  --peak: #915679;
  --snow: #db91a1;
  --hill: #713e66;
  --valley: #58345c;
  --bank: #3b2347;
  --woods: #291a36;
  --front: #170f23;
  background: linear-gradient(transparent, #482b51 17%, #fa9b99 44%, #4f2c56 80%);
}
.night .sun, .dark .sun {
  background: #ffebcf;
  box-shadow: 0 0 60px 4px #ffdcbc55;
}
.night .stars, .dark .stars { display: block; }
.night .clouds, .dark .clouds { opacity: .25; }
@media (max-width: 730px) {
  .sun { width: 44px; left: 86%; top: 26%; }
}
</style>
