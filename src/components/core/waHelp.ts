// Shown on the Hubs page. Same commands as src/server/whatsapp/grammar.ts.
export const HELP_LINES = [
  "LOG <ref> <hub> s1 done 40 rej 2 present 6   (today's output for one stage)",
  "ACCEPT <ref>                                 (the hub takes its part)",
  "DECLINE <ref> <reason>                       (a reason is required)",
  "YES / NO                                      (confirm or cancel the last message)",
].join("\n");
