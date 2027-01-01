import type { assistant as base } from "../en/assistant";

export const assistant: Record<keyof typeof base, string> = {
  "asst.title": "Avustajan nimi ja ulkoasu",
  "asst.body": "Anna tekoälyavustajalle haluamasi nimi. Se esittäytyy asiakkaillesi tällä nimellä, ja nimi loistaa hallintapaneelin hologrammissa.",
  "asst.name": "Avustajan nimi",
  "asst.nameHint": "Enintään 20 merkkiä. Jätä tyhjäksi, jos et halua nimeä.",
  "asst.invalidName": "Käytä vain kirjaimia, numeroita ja välilyöntejä, enintään 20 merkkiä.",
  "asst.look": "Hallintapaneelin tausta",
  "asst.lookHint": "Liikkuva hologrammi tekee hallintapaneelista tumman. Poista se käytöstä, jos haluat tavallisen ulkoasun.",
  "asst.cyan": "Hologrammi alustan värissä",
  "asst.violet": "Violetti hologrammi",
  "asst.emerald": "Vihreä hologrammi",
  "asst.gold": "Kultainen hologrammi",
  "asst.off": "Ei hologrammia",
  "asst.greeting": "Hei! Olen {name}. Miten voin auttaa?",
};
