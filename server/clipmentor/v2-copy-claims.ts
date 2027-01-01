export function v2ClaimErrors({ms, zh}: {ms: string; zh: string}) {
  const errors: string[] = [];
  if (/\b(?:terus buktikan|jaminan|dijamin|terbukti|menyembuhkan|merawat)\b/iu.test(ms)
    || /直接证明|受众很广|经证实|保证有效|治愈/u.test(zh)) errors.push('口播有未经证实的外推或保证');
  if (/\b(?:keluarkan|membuang|mengeluarkan)\s+toksin\b/iu.test(ms)
    && !/\b(?:kata|katanya|menurut|dakwa)\b/iu.test(ms)) errors.push('功效口播缺少原作者归因');
  if (/排毒|排出(?:体内)?毒素|消除异味/u.test(zh)
    && !/原作者|她说|他说|自述|转述/u.test(zh)) errors.push('中文功效口播缺少原作者归因');
  return errors;
}

const pat=/(?:\d+(?:[.,]\d+)?|[零一二三四五六七八九十百两半]+)\s*(?:秒|s\b|saat\b|detik\b)|(?:saat|detik)\s*(?:ke[- ]?)?(?:\d|satu|dua|tiga|empat|lima|enam|tujuh|lapan|sembilan|sepuluh)|\b\d{1,2}:\d\d\b|(?:satu|dua|tiga|empat|lima|enam|tujuh|lapan|sembilan|sepuluh)\s+(?:saat|detik)\b/iu;
const camera=/同(?:一|个|一个)?机位|(?:固定|单一?|共用|原|不换|不动|保持|锁定|锁死)机位|机位(?:不[动变换]|未[动变换]|没[有]?[动变换]|始终|固定|相同|一致)|(?:kamera|camera|tripod|posisi kamera|kedudukan kamera)\s+(?:yang\s+)?(?:tetap|statik|sama|tak (?:bergerak|berubah|tukar))|(?:lock|kunci|tetapkan|satu|fixed|same)\s+(?:posisi\s+)?(?:kamera|camera)/iu;
export function invalidV3TimingOrCamera(text:string) {
  return camera.test(text)||pat.test(text);
}
