// Singular/plural copy in both languages. Returns a [Hebrew, English] pair, so it plugs straight into L(...):
//   L(...plural(n, "דרישה אחת", "{n} דרישות", "1 request", "{n} requests"))
// The "one" forms are used as written when n === 1 (Hebrew counts one after the noun: "דרישה אחת").
// In the "many" forms {n} is replaced by the number (grouped, en-US digits); without {n} the number is put in front.
export function plural(n: number, oneHe: string, manyHe: string, oneEn: string, manyEn: string): [string, string] {
  if (n === 1) return [oneHe, oneEn];
  const num = n.toLocaleString("en-US");
  const fill = (s: string) => (s.includes("{n}") ? s.replaceAll("{n}", num) : `${num} ${s}`);
  return [fill(manyHe), fill(manyEn)];
}
