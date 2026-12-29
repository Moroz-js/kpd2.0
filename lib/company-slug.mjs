const reserved = new Set(["login", "admin", "api", "cabinet", "me", "executor", "responsible", "projects", "public"]);
const translit = Object.fromEntries([..."абвгдеёжзийклмнопрстуфхцчшщъыьэюя"].map((letter, i) =>
  [letter, ["a","b","v","g","d","e","yo","zh","z","i","y","k","l","m","n","o","p","r","s","t","u","f","h","ts","ch","sh","sch","","y","","e","yu","ya"][i]]));

export function validCompanySlug(value) {
  return /^[a-z0-9-]{1,200}$/.test(value) && !reserved.has(value);
}

export function companySlug(name, used = new Set()) {
  const base = name.toLowerCase().replace(/[а-яё]/g, (letter) => translit[letter])
    .replace(/[^a-z0-9]+/g, "-").slice(0, 190).replace(/^-|-$/g, "") || "company";
  let slug = base;
  for (let i = 2; !validCompanySlug(slug) || used.has(slug); i++) slug = base + "-" + i;
  return slug;
}
