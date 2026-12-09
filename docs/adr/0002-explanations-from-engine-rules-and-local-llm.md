# Explanations come from Stockfish, rules and a local LLM, not Claude

Coaching text is built in three layers. Stockfish decides what is true (Best Move, Expected Points lost). Built-in rules name the reason (hung piece, missed fork). A local LLM served by Ollama only turns those facts into sentences and is never asked to judge a position itself. If the local LLM is not running, the app falls back to the rule-only text. We don't call Claude because the app must cost nothing to run. Anthropic's terms require API-key (paid) authentication for apps built on Claude, so a Claude Pro subscription can't power the app.

## Considered Options

- **Claude via the Player's Pro login (Agent SDK or `claude -p`)**: Anthropic directs app developers to API keys. Personal use is a gray area, and Pro usage windows would run out fast.
- **Claude via a paid API key**: works well, but costs money per game.
- **LLM alone, without the engine**: language models miscalculate chess and invent moves.
