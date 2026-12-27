const categoryTerms = {
  cafe: "كافيه كافيهات قهوة coffee cafe",
  cafe_complex: "كافيهات مجمع قهوة coffee cafe",
  restaurant: "مطعم مطاعم restaurant food",
  park: "حديقة حدائق متنزه منتزه park garden",
  cinema: "سينما cinema movie",
  theater: "مسرح مسارح theater theatre",
  mall: "مول تسوق mall shopping",
  entertainment: "ترفيه العاب entertainment",
  attraction: "معالم سياحة متحف museum attraction",
  sports: "رياضة رياضي gym sports",
};

export function normalizeSearch(text) {
  return String(text || "").toLowerCase().normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

export function searchPlaces(places, query, limit = 60) {
  const q = normalizeSearch(query);
  if (!q) return [];
  const words = q.split(" ").filter(word => !["في", "فى", "ب", "near", "in"].includes(word))
    .map(word => word.startsWith("ال") && word.length > 4 ? word.slice(2) : word);
  if (!words.length) return [];
  return places.flatMap(place => {
    const names = [place.name, place.name_ar, place.name_en, ...(place.aliases || [])]
      .filter(Boolean).map(normalizeSearch);
    const extra = normalizeSearch([place.address, place.district, place.city, place.governorateName,
      place.subcategory, place.cuisine, categoryTerms[place.category]].filter(Boolean).join(" "));
    const haystack = names.join(" ") + " " + extra;
    if (!words.every(word => haystack.includes(word))) return [];
    const primary = [place.name, place.name_ar, place.name_en].filter(Boolean).map(normalizeSearch);
    const score = primary.includes(q) ? 0 :
      names.includes(q) ? 1 :
      primary.some(name => name.startsWith(q)) ? 2 :
      names.some(name => name.includes(q)) ? 3 :
      words.every(word => names.join(" ").includes(word)) ? 4 : 5;
    return [{ place, score }];
  }).sort((a, b) => a.score - b.score || String(a.place.name).localeCompare(String(b.place.name), "ar"))
    .slice(0, limit).map(item => item.place);
}
