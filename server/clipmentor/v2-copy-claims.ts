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
