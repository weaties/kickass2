import { readFileSync } from "node:fs";

export const config = JSON.parse(readFileSync(new URL("../board/config.json", import.meta.url), "utf8"));
config.trackerRepo = "org/tracker";
config.people = { po: ["pat"], coo: ["sam"], developer: ["dev"], bots: ["pm-bot"] };
