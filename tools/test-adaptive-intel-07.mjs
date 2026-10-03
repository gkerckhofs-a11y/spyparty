const profile = n => {
  if (n <= 19) return 4;
  if (n <= 29) return 6;
  if (n <= 49) return 10;
  if (n <= 79) return 14;
  return 20;
};

for (const n of [12, 16, 19, 20, 29, 30, 40, 49, 50, 60, 79, 80, 100, 120]) {
  const k = Math.min(profile(n), Math.floor(n / 2), 24);
  const holders = Array.from({ length: k }, (_, target) =>
    Array.from({ length: n }, (_, i) => i).filter(i => i % k === target).length
  );
  const min = Math.min(...holders);
  const max = Math.max(...holders);
  if (k < 2 || min < 2) throw new Error(`Réseau insuffisant pour ${n} joueurs : ${k} cibles, min ${min} porteurs.`);
  console.log(`${String(n).padStart(3)} joueurs · ${String(k).padStart(2)} cibles · ${min}-${max} porteurs/cible`);
}
console.log("✅ Simulation Adaptive Intel 0.7 OK");
