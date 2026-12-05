/**
 * İlan metninde yasaklı veya riskli ürün çağrıştıran sözcükler için uyarı.
 * Yalnızca uyarıdır: engellemez ve yasaklı yük beyanının yerine geçmez. Sözcük
 * listesi eksiksiz değildir; yanlış uyarı da verebilir.
 */
const RULES: { category: string; words: string[]; exact?: string[] }[] = [
  { category: 'Silah ve mühimmat', words: ['silah', 'tabanca', 'tüfek', 'tüfeğ', 'mermi', 'fişek', 'fişeğ', 'şarjör', 'bıçak', 'bıçağ', 'kama'] },
  { category: 'Patlayıcı ve havai fişek', words: ['patlayıcı', 'bomba', 'dinamit', 'barut', 'maytap', 'torpil'] },
  { category: 'Yanıcı madde ve gaz', words: ['benzin', 'mazot', 'tiner', 'gazyağ', 'yakıt', 'yakıtı', 'tüp', 'aseton', 'yanıcı', 'solvent', 'doğalgaz'], exact: ['gaz', 'lpg'] },
  { category: 'Aşındırıcı veya zehirli kimyasal', words: ['asit', 'asid', 'zehir', 'kimyasal', 'kostik', 'radyoaktif'] },
  { category: 'Pil ve akü', words: ['akü', 'batarya', 'powerbank', 'lityum'], exact: ['pil', 'piller'] },
  { category: 'Uyuşturucu', words: ['uyuşturucu', 'esrar', 'eroin', 'kokain', 'bonzai', 'marihuana', 'kannabis', 'captagon'] },
  { category: 'İlaç ve tıbbi ürün', words: ['ilaç', 'ilac', 'reçete', 'serum'], exact: ['hap', 'haplar', 'aşı', 'aşılar', 'aşısı'] },
  { category: 'Alkol ve tütün', words: ['alkol', 'rakı', 'şarap', 'viski', 'votka', 'sigara', 'tütün', 'nargile'], exact: ['bira', 'biralar'] },
  { category: 'Canlı hayvan', words: ['hayvan', 'kedi', 'köpek', 'köpeğ', 'yavru', 'kuş', 'balık', 'balığ'] },
  { category: 'Para ve değerli eşya', words: ['nakit', 'mücevher', 'ziynet', 'döviz', 'külçe'], exact: ['para', 'paralar', 'altın', 'altınlar'] },
];

const fold = (s: string) =>
  s
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıöşüâîû]/g, (c) => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' })[c]!);

/** Yaygın ad çekim ekleri; "gaz" ile "gazete" gibi sözcükler karışmasın. */
const SUFFIX = /^(l[ae]r)?(y?[iu]|s[iu]|[iu]m|m|y[ae]|[ae]|[dt][ae]n?|n[iu]n|l[iu]k?|s[iu]z|ci)?(i|u|y[ae]|n[ae]|n[dt][ae]n?)?$/;

const matches = (word: string, stem: string) => word.startsWith(stem) && SUFFIX.test(word.slice(stem.length));

export interface RiskWarning {
  category: string;
  /** Metinde uyarıya yol açan sözcükler. */
  words: string[];
}

export function riskWarnings(text: string): RiskWarning[] {
  const original = text.toLocaleLowerCase('tr-TR').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return RULES.flatMap(({ category, words: stems, exact = [] }) => {
    const found = original.filter((word) => {
      const w = fold(word);
      return exact.some((e) => fold(e) === w) || stems.some((s) => matches(w, fold(s)));
    });
    return found.length ? [{ category, words: [...new Set(found)] }] : [];
  });
}
