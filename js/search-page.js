import { searchPlaces, normalizeSearch, isBannedSearchPlace } from "./search-matching.js";

const input = document.getElementById("directory-search-input");
const form = document.getElementById("directory-search-form");
const status = document.getElementById("directory-status");
const results = document.getElementById("directory-results");
let places = null;
let timer;
input.value = (new URLSearchParams(location.search).get("search") || "").slice(0, 200);

function render() {
  results.replaceChildren();
  if (!normalizeSearch(input.value)) {
    status.textContent = "اكتب اسم مكان أو نوعه للبدء.";
    return;
  }
  if (!places) return;
  const matches = searchPlaces(places, input.value);
  status.textContent = matches.length
    ? `النتائج المعروضة ${matches.length}${matches.length === 60 ? " — جرّب تضييق البحث بالمنطقة" : ""}`
    : "مفيش نتائج مطابقة في الدليل الحالي. جرّب اسمًا أقصر أو اكتب المنطقة.";
  const fragment = document.createDocumentFragment();
  for (const place of matches) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = `pages/place.html?id=${encodeURIComponent(place.id)}&source=directory`;
    const name = document.createElement("strong");
    name.textContent = place.name;
    const info = document.createElement("small");
    info.textContent = [...new Set([place.subcategory, place.address, place.district, place.city, place.governorateName].filter(Boolean))].join(" · ") || "تفاصيل المنطقة غير متاحة";
    link.append(name, info);
    item.append(link);
    fragment.append(item);
  }
  results.append(fragment);
}

input.addEventListener("input", () => {
  clearTimeout(timer);
  timer = setTimeout(render, 120);
});
form.addEventListener("submit", event => {
  event.preventDefault();
  clearTimeout(timer);
  render();
});
status.textContent = "جاري تحميل دليل الأماكن…";
fetch("data/search-index.json").then(response => {
  if (!response.ok) throw new Error("load");
  return response.json();
}).then(data => {
  if (!Array.isArray(data.places)) throw new Error("format");
  places = data.places.filter(place => !isBannedSearchPlace(place));
  render();
}).catch(() => {
  status.textContent = "تعذر تحميل دليل الأماكن. حدّث الصفحة وحاول تاني.";
});
