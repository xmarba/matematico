# Matematico – třídní hra

Webová hra pro učitele (plátno/projektor) a až 120 studentů (mobily).
Běží na počítači učitele, nepotřebuje internet ani žádné účty – jen společnou síť.

## Co je potřeba

* **Node.js** verze 18 nebo novější (https://nodejs.org, stačí verze „LTS“).
  Žádné další balíčky se neinstalují.
* Počítač učitele a mobily studentů ve **stejné síti** (školní Wi-Fi).

## Varianta A: bez instalace, na počítači učitele (přenosný Node.js)

Node.js se nemusí instalovat (nepotřebuješ práva správce):

1. Na https://nodejs.org/en/download zvol Windows, „Standalone Binary (.zip)“, x64.
2. Z archivu zkopíruj soubor `node.exe` do nové složky `node` uvnitř složky hry,
   tedy `matematico\node\node.exe`.
3. Spusť `spustit.bat`. Použije se tento node.exe, nic se neinstaluje.

## Varianta B: hra na internetu zdarma (Render.com)

Studenti se připojí odkudkoli (i přes mobilní data), na počítači nic neběží
a nevadí ani školní Wi-Fi s izolací zařízení.

1. Založ si účet na https://github.com a vytvoř nový repozitář (např. `matematico`).
   Tlačítkem „Add file → Upload files“ do něj nahraj obsah této složky
   (soubory `server.js`, `scoring.js`, `package.json` a složku `public`).
2. Založ si účet na https://render.com (přihlášení přes GitHub).
3. **New → Web Service**, vyber repozitář a vyplň:
   * Runtime: **Node**, Build Command: nech prázdné nebo `npm install`,
     Start Command: `node server.js`, Instance Type: **Free**
   * Environment Variables: `TEACHER_KEY` = vlastní heslo učitele (např. `kapitan2027`)
4. Po nasazení dostaneš adresu typu `https://matematico-xyz.onrender.com`.
   * plátno učitele: `https://matematico-xyz.onrender.com/ucitel?klic=kapitan2027`
   * QR kód na plátně už ukazuje správnou veřejnou adresu.

Omezení bezplatného tarifu: server po 15 minutách bez provozu usne a první
otevření pak trvá asi minutu. **Otevři proto plátno pár minut před hodinou.**
Dokud je plátno otevřené, drží server vzhůru samo. Render může bezplatný server
občas restartovat; studenti se pak jen znovu přihlásí.

## Spuštění (s nainstalovaným Node.js)

* **Windows:** dvojklik na `spustit.bat`
* **jinde:** v této složce příkaz `node server.js`

Server vypíše adresu plátna učitele (obsahuje tajný klíč `?klic=…`) a sám ji otevře
v prohlížeči. Stránku dej na projektor (tlačítko *Celá obrazovka* nebo klávesa F).

## Průběh hry

1. Na plátně je QR kód s adresou hry. Studenti ho naskenují a zadají přezdívku
   (2–20 znaků, každá jen jednou).
2. Učitel klikne na **Spustit hru**. Vylosuje se první číslo (1–13, každé nejvýše 4×).
3. Studenti klepnou do prázdného políčka. Dokud učitel nevylosuje další číslo,
   můžou tah vrátit klepnutím na tmavé políčko.
4. Když mají všichni umístěno, rozsvítí se **Vylosovat další číslo**
   (funguje i mezerník/Enter, takže se dá použít prezentér).
   Pokud někdo nereaguje (vybitý mobil), tlačítko **Losovat i tak** mu číslo
   doplní do první volné buňky.
5. Po 25. čísle se kolo samo vyhodnotí. Každý student vidí své body a figury,
   na plátně jsou tři nejlepší (při shodě bodů sdílí hráči místo).
6. Studenti potvrdí **Hrát další kolo**, učitel klikne na **Další kolo** a pak
   znovu na **Spustit hru**. Hrají ti, kdo potvrdili. Nově příchozí se mohou
   připojit kdykoli a hrají od dalšího kola.

Kliknutím na jméno v seznamu hráčů lze hráče odebrat (např. nevhodná přezdívka).
Menu „⋯“ umí zrušit rozehrané kolo nebo smazat všechny hráče.

## Bodování

Hodnotí se 5 řádků, 5 sloupců a 2 uhlopříčky mezi rohy. V každé řadě se počítá
jen nejcennější figura:

| figura | body |
|---|---|
| dvojice | 10 |
| 2 × dvojice | 30 |
| trojice | 50 |
| dvojice a trojice | 80 |
| čtveřice | 100 |
| postupka | 100 |
| postupka 9–13 | 110 |
| 1-1-1-13-13 | 110 |
| 1-1-13-13-13 | 110 |

Figura v uhlopříčce má +10 bodů. Postupka nepřechází přes 13 → 1
(10-11-12-13-1 tedy není postupka).

## Když se mobily nepřipojí

* Zkontroluj, že jsou mobily na stejné Wi-Fi jako počítač (ne na mobilních datech).
* Windows se při prvním spuštění zeptá na **povolení v bráně firewall** – povol
  přístup pro soukromé sítě. Případně povol příchozí spojení na port 3000.
* Některé školní Wi-Fi sítě zakazují spojení mezi zařízeními („izolace klientů“).
  Pak je potřeba požádat správce sítě o výjimku, nebo hru spustit na školním
  serveru (viz níže).
* Má-li počítač víc síťových karet, vyber pod QR kódem tu správnou adresu.

## Nastavení (proměnné prostředí)

| proměnná | význam | výchozí |
|---|---|---|
| `PORT` | port serveru | 3000 |
| `MAX_PLAYERS` | maximální počet hráčů | 120 |
| `TEACHER_KEY` | pevný klíč učitele (jinak se vygeneruje při každém spuštění) | náhodný |
| `PUBLIC_URL` | veřejná adresa pro QR kód při provozu na serveru, např. `https://hra.skola.cz` | – |
| `NO_OPEN` | neotevírat prohlížeč při spuštění | – |

Stav hry je jen v paměti. Po restartu serveru se studenti přihlásí znovu
(mobil jim to sám nabídne).

## Soubory

* `server.js` – server, herní logika, živé spojení (Server-Sent Events)
* `scoring.js` – vyhodnocení figur
* `public/teacher.html` – plátno učitele
* `public/student.html` – stránka pro mobily
* `public/qr.js` – generátor QR kódů (funguje bez internetu)
