# SMS texts: free-spins chest promo

Limits used (checked with `smsParts` from app/lib.js; `{brand}` replaced by "FLAGMAN" (7 chars, longest name), `{link}` by a 32-char URL `https://gotzy.link/xxxxxxxxxxxxx`; a 36-char link is shown for margin):
- GSM-7: max 160 chars in one SMS. UCS-2 (any Cyrillic, or PT letters ã õ ç á í ó ú â ê ô): max 70 chars.
- No GSM-7 extended characters (€ [ ] { } ~ ^ \ |) in the text itself, no emoji, no smart quotes/dashes.
- Each text contains `{brand}` and `{link}` exactly once. "FS" instead of "free spins". No amounts.

## RU

| text | encoding | length (link 32) | parts | length (link 36) | parts (link 36) |
|---|---|---|---|---|---|
| {brand}: для вас сундук с FS! {link} | UCS-2 | 62 | 1 | 66 | 1 |
| {brand}: ваши FS уже ждут! {link} | UCS-2 | 59 | 1 | 63 | 1 |
| {brand}: FS ждут недолго, жмите {link} | UCS-2 | 64 | 1 | 68 | 1 |
| {brand} дарит вам сундук с FS: {link} | UCS-2 | 63 | 1 | 67 | 1 |

## EN

| text | encoding | length (link 32) | parts | length (link 36) | parts (link 36) |
|---|---|---|---|---|---|
| {brand}: a gift chest is waiting for you! Open it to get your FS promo code: {link} | GSM-7 | 109 | 1 | 113 | 1 |
| {brand}: your FS are ready. Open the chest and grab your promo code: {link} | GSM-7 | 101 | 1 | 105 | 1 |
| {brand}: limited time only! Open your chest and claim your FS before the offer ends: {link} | GSM-7 | 117 | 1 | 121 | 1 |
| {brand} has a surprise just for you: a chest with FS. Open it here: {link} | GSM-7 | 100 | 1 | 104 | 1 |

## DE

| text | encoding | length (link 32) | parts | length (link 36) | parts (link 36) |
|---|---|---|---|---|---|
| {brand}: Eine Geschenktruhe wartet auf dich! Öffne sie und hol dir deinen FS-Code: {link} | GSM-7 | 115 | 1 | 119 | 1 |
| {brand}: Deine FS sind bereit. Öffne die Truhe und sichere dir deinen Promo-Code: {link} | GSM-7 | 114 | 1 | 118 | 1 |
| {brand}: Nur für kurze Zeit! Öffne deine Truhe und hol dir FS, bevor das Angebot endet: {link} | GSM-7 | 120 | 1 | 124 | 1 |
| {brand} hat eine Überraschung für dich: eine Truhe mit FS. Öffne sie hier: {link} | GSM-7 | 107 | 1 | 111 | 1 |

## PT (a) GSM-7, sem acentos - recomendado

| text | encoding | length (link 32) | parts | length (link 36) | parts (link 36) |
|---|---|---|---|---|---|
| {brand}: um bau de presentes espera por voce! Abra e receba seu codigo de FS: {link} | GSM-7 | 110 | 1 | 114 | 1 |
| {brand}: seus FS estao prontos. Abra o bau e pegue seu codigo promocional: {link} | GSM-7 | 107 | 1 | 111 | 1 |
| {brand}: por tempo limitado! Abra seu bau e garanta FS antes que a oferta acabe: {link} | GSM-7 | 113 | 1 | 117 | 1 |
| {brand} preparou uma surpresa para voce: um bau com FS. Abra aqui: {link} | GSM-7 | 99 | 1 | 103 | 1 |

## PT (b) UCS-2, com acentos

| text | encoding | length (link 32) | parts | length (link 36) | parts (link 36) |
|---|---|---|---|---|---|
| {brand}: um baú com FS para você {link} | UCS-2 | 65 | 1 | 69 | 1 |
| {brand}: seus FS já estão prontos {link} | UCS-2 | 66 | 1 | 70 | 1 |
| {brand}: FS só por pouco tempo! {link} | UCS-2 | 64 | 1 | 68 | 1 |
| {brand} preparou FS para você: {link} | UCS-2 | 63 | 1 | 67 | 1 |

Recommendation for PT: set (a). It stays one SMS with a full sentence (up to 160 chars), while the accented set (b) has only ~31 chars of its own text. Missing accents are common and accepted in BR SMS. The wording is Brazilian Portuguese (voce); for Portugal, rewrite with "tu".
