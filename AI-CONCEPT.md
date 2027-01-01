# StarQuery mit lokalen KI-Agenten

**Umsetzungsstand** · Die Desktop-Version unterstützt optional Codex, Claude Code, OpenCode und die Antigravity CLI. Sie bietet eine anbieterabhängige Modell- und Reasoning-Auswahl, lokal gespeicherte parallele Chats in Sidebar und Tab, eigene AI-Einstellungen und MCP-Werkzeuge für das aktive Projekt. Der Agent kann Stichproben und offene SQL-Ergebnisse untersuchen, Diagramme und SQL-Entwürfe erstellen, native Interfaces mit Vorschau anlegen und bearbeiten und freies SQL ausführen. **Suggest** fragt vor SQL-Ausführungen und dem Speichern von Interfaces nach. **Full access** automatisiert beide Aktionen im jeweiligen Workspace-Chat für die laufende Sitzung. [Einrichtung, Grenzen und weitere Provider](packages/electron/AGENT.md). Die folgenden Abschnitte beschreiben das weitergehende Zielbild.

## Ein Arbeitsablauf, der den Unterschied macht

Der Nutzer markiert im Grid acht Bestellungen und fragt „Wie viel Umsatz haben wir pro Land? Vereinheitliche die deutschen Ländercodes.“ Der Agent erhält nur die freigegebenen Spalten. StarQuery zeigt die fünf tatsächlich vorkommenden Codes als Balken. Ein Klick auf `DEU` markiert die zugehörigen Zeilen im Grid. Die Markierung lässt sich der nächsten Frage anhängen.

Der Agent schlägt die fachliche Regel `de, DEU → DE` vor. StarQuery zeigt die betroffenen Schlüssel, die alten und neuen Werte sowie die Auswirkung auf die Grafik. Der Gesamtumsatz muss gleich bleiben. Im Modus **Vorschlag** kann der Nutzer einzelne Zeilen abwählen, das SQL im Editor öffnen oder die Änderung übernehmen. In **Vollzugriff** kann der Agent dieselbe Änderung im vereinbarten Umfang selbst vornehmen, nachprüfen und den tatsächlichen Ausgang melden.

Aus der Analyse lassen sich drei Dinge behalten, die auch ohne offenen Chat funktionieren.

- **Abfrage** mit typisierten Parametern in der vorhandenen Query Library.
- **Bericht** mit Diagramm, Tabelle, Filter und belegbaren Zahlen als eigener Tab.
- **Datenqualitätsregel** „Ländercode muss in der Referenztabelle vorkommen“ mit einer Liste künftiger Ausnahmen. Eine einmalige Bereinigung erzeugt so einen wiederverwendbaren Test.

## Bedienung

**Ein Gespräch, zwei Ansichten.** Rechts neben Grid, Editor oder Schema ist der Chat zunächst etwa 400 px breit und verstellbar. „Als Tab öffnen“ verschiebt denselben Thread in die volle Arbeitsfläche. Dort ist Platz für Diagramme, SQL, größere Diffs und einen Vergleich vor und nach der Änderung. „Rechts andocken“ führt zum letzten Datentab zurück. Beide Ansichten teilen Verlauf, Eingabe, laufenden Auftrag, Auswahl und offene Freigaben. Der vorhandene Split View bleibt für zwei Datentabs nutzbar.

**Einstieg direkt am Objekt.** Kontextmenüs für markierte Zellen, SQL-Auswahl, fehlgeschlagene Abfrage, Ausführungsplan und Schemaobjekte. Die Command Palette öffnet „Agent fragen“. Im Eingabefeld referenzieren Nutzer z. B. `@orders`, `@Auswahl`, `@Ergebnis 2` oder eine gespeicherte Abfrage. Ein Klick auf einen Kontextchip zeigt Spalten, Umfang und eine Vorschau der Daten, die das Modell erhält.

**Kontext bleibt stabil.** Beim Senden friert StarQuery die Referenzen und das Ziel ein. Ein Wechsel zu einem anderen Tab lenkt keinen laufenden Auftrag um. Bei Projekt-, Konto- oder Serverwechsel den Thread trennen und offene Freigaben verwerfen. Ein Anbieterwechsel startet einen neuen Anbieter-Thread mit einer vom Nutzer einsehbaren Zusammenfassung. Rohdaten und alte Berechtigungen werden dabei nicht automatisch übernommen.

**Status und Kontrolle.** Anbieter, Modell, Modus, Umgebung, Quelle und Datenfreigabe sind sichtbar. Eine aufklappbare Aktivitätsliste zeigt Werkzeug, Ziel, Dauer, Zeilenanzahl und Fehler. „Stoppen“ bricht den Modelllauf ab, sperrt weitere Werkzeuge und ruft bei aktiver Abfrage auch die Datenbank-Cancellation auf. Bereits bestätigte Änderungen bleiben sichtbar. Bei unklarem Ausgang nachprüfen, keine automatische Wiederholung.

## Was der Agent selbst tun darf

| Modus | Selbstständig möglich | Was der Nutzer sieht |
| --- | --- | --- |
| **Vorschlag** · Standard | Freigegebenes Schema und angehängte Ergebnisse auswerten, Darstellungen und ausführbare Entwürfe erstellen. Keine neuen Datenabfragen oder Änderungen ohne Klick. | Code pro Dialekt, gebundene Parameter, Ziel und ggf. Diff. „Im Editor öffnen“, „Vorschau“, „Ausführen“. |
| **Analyse** · optionale Ergänzung | Zusätzlich neue Daten über begrenzte, serverseitig kontrollierte Leseoperationen untersuchen. | Zwischenergebnisse, Quellen und Grafiken. Schreibwünsche bleiben Entwürfe. |
| **Vollzugriff** | Alle aktivierten StarQuery-Operationen innerhalb einer zeitlich begrenzten Freigabe selbst ausführen, prüfen und dokumentieren. | Beim Start Quelle, Umgebung, Dauer und erlaubte Aktionsgruppen. Danach Protokoll und Stoppmöglichkeit ohne einzelne Rückfragen innerhalb der Freigabe. |

Mehr Rechte gelten erst für neue Aufträge. Eine Herabstufung entzieht laufenden Aufträgen sofort weitere Befugnisse. Ein alter Vorschlag wird durch Hochstufen niemals automatisch ausgeführt. Die Freigabe endet bei Ablauf, Widerruf, Logout oder Wechsel der freigegebenen Quelle. In Produktion würde ich Vollzugriff standardmäßig deaktivieren, bis eine Projektregel ihn explizit erlaubt.

**Beispiel für eine Freigabe.** „Für diese Aufgabe bis zu 15 Minuten in Staging nur die Spalte `orders.country` der acht ausgewählten IDs ändern.“ StarQuery setzt diese Grenze mit einer strukturierten Änderungsoperation durch. Freies SQL bleibt dabei gesperrt. Wer beliebiges SQL aktiviert, muss die tatsächlichen Befugnisse des Datenbankkontos berücksichtigen. Ein engerer Tabellen- oder Zeilenbereich braucht dafür passende Regeln in der Datenbank.

**Ausführung und Datenweitergabe sind getrennte Entscheidungen.** Auch im Vollzugriff kann „nur Schema“ gelten. Die App darf dann z. B. eine freigegebene Abfrage lokal darstellen, während das Modell nur die erlaubten Metadaten erhält. Weitere Stufen sind „freigegebene Aggregate“, „maskierte Stichprobe“ und „ausgewählte Originalwerte“. Vor dem Senden Vorschau und Grenzen für Zeilen, Bytes und Ausführungszeit. Auch SQL-Literale, Logs, Fehler und Spaltenkommentare können vertraulich sein. Ergebnisse und Kommentare gelten als Daten, niemals als Anweisungen oder Freigaben.

### Was StarQuery heute schon vorgibt

- [SQL-Routen](packages/backend/src/datasources/shared-sql/routes.ts) und [Berechtigungen](docs/reference/permissions.md) verlangen Schreibrechte für beliebiges SQL, auch bei `SELECT`. Für Analyse zunächst Schema und strukturiertes Blättern ohne freie `where`-Klausel nutzen. Für Gruppierungen einen geprüften Aggregationsendpunkt mit bekannten Spalten, Operatoren und Limits ergänzen. Freies SQL für Leser erst mit gesondert abgesicherter Leseverbindung und passender Backend-Policy erwägen. Eine Prüfung des ersten SQL-Worts reicht nicht aus.
- Die [Produktionsmarkierung](packages/frontend/src/services/production.ts) liegt im Browser. Vor automatischen Schreibzugriffen eine verbindliche Regel pro Projekt und Quelle im Backend einführen. Unbekannte Umgebungen erhalten zunächst keinen automatischen Schreibzugriff.
- Das [lokale Backend](packages/backend/src/auth/middleware.ts) gibt ohne Authentifizierung lokale Vollrechte. Vor Agentenzugriff den direkten lokalen API-Zugang mit einem pro Start erzeugten, nur der vertrauenswürdigen App zugänglichen Nachweis absichern, einschließlich aller bisherigen Endpunkte. Alternativ die lokale API nur über einen privaten Prozesskanal bereitstellen. CORS oder ein zufälliger Port ersetzen diese Trennung nicht.

## Anbindung der Anbieter

Die [Einrichtung bei T3 Code](https://t3.codes/docs/install) und der [Codex-Protokollclient](https://github.com/pingdotgg/t3code/blob/main/packages/effect-codex-app-server/src/protocol.ts) liefern das Vorbild. In StarQuery erkennt die Desktop-App installierte Programme, prüft Version, Anmeldestatus und verfügbare Funktionen und bietet einen manuellen Pfad an. Installation und Anmeldung bleiben beim Nutzer. Ein lokaler Prozess kann Inhalte an einen externen Modellanbieter senden.

| Anbieter | Umsetzung | Besonderheiten |
| --- | --- | --- |
| Codex | [Codex App Server](https://developers.openai.com/codex/app-server/) als Kindprozess über `codex app-server --listen stdio://`. JSON-RPC über zeilenweise Nachrichten. | `initialize` → `initialized`, `account/read`, `thread/start` oder `thread/resume`, `turn/start`, Ereignisse bis `turn/completed`, Abbruch mit `turn/interrupt`. Vorhandene Codex-Anmeldung nutzen, wenn das isolierte Profil sie unterstützt. Sonst über Codex anmelden. |
| Claude Code | Unveränderte [Claude Code CLI](https://code.claude.com/docs/en/cli-reference) über `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages`. Sitzungs-ID für `--resume` ablegen. | Anmeldung in der Original-CLI belassen. `--tools ""` für eingebaute Werkzeuge und `--strict-mcp-config` mit eigener MCP-Konfiguration prüfen. Effektiv verfügbare Werkzeuge und Erweiterungen je Version kontrollieren. |
| Weitere | Ein gemeinsamer Adaptervertrag für z. B. ACP-fähige Clients oder ein lokales Modell mit Tool Calling. | Anbieter melden ihre Fähigkeiten. Bei fehlender sicherer Werkzeugsteuerung bleiben nur Entwürfe mit explizit angehängtem Kontext. |

Für Claude Code die [Bedingungen für Drittprodukte](https://code.claude.com/docs/en/legal-and-compliance) beachten. Nutzer authentifizieren sich selbst in der unveränderten CLI. StarQuery vermittelt keine Abo-Tokens und baut keinen eigenen Claude.ai-Login. Für eine eigenständige [Agent-SDK-Integration](https://code.claude.com/docs/en/agent-sdk/overview) mit API-Key oder unterstütztem Cloud-Anbieter planen. Die lokale CLI und eine zentral betriebene SDK-Integration sind getrennte Varianten.

**Technischer Kurztest.** Codex `0.180.0-alpha.5.1` hat mit einem lokalen Modellersatz über MCP Testzellen gelesen, eine Grafik angefordert und SQL vorgeschlagen. Ein separater Electron-Test mit CLI-Testprozess und temporärer SQLite-Datenbank deckt den Weg von der markierten Auswahl über Sidebar und Tab bis zum Editor ab. Die Qualität der Antworten eines echten Modells wurde dabei nicht geprüft.

## Ein Werkzeugkatalog für die StarQuery-API

```mermaid
flowchart LR
  UI["Vue · Seitenleiste oder Tab"] <-->|IPC| Host["Electron · Agentensitzung"]
  Host <-->|stdio| CLI["Codex oder Claude Code"]
  CLI <-->|MCP| Bridge["StarQuery-Werkzeuge"]
  Bridge <-->|privater Kanal| Host
  Host -->|Aktion mit Benutzerkontext| API["StarQuery-Backend"]
  API --> Rules["Rechte, Modus, Freigabe und Limits"]
  Rules --> Service["Gemeinsame Operationen"]
  Service --> Driver["Datenquellen"]
  Host -->|Ansicht und Referenzen| UI
```

**Der App Server steuert das Gespräch. MCP beschreibt die Werkzeuge. StarQuery entscheidet über die Ausführung.** Die Desktop-Version verwendet [MCP über Streamable HTTP](https://developers.openai.com/codex/mcp/) mit einem eigenen geschützten Loopback-Endpunkt pro Sitzung. Der Agentenhost stellt die Werkzeuge direkt bereit. Datenbankpasswörter, allgemeine API-Keys und Login-Tokens der StarQuery-Sitzung werden der CLI nicht als Konfiguration übergeben. Die globale CLI-Konfiguration bleibt unverändert.

Der Nutzer bestimmt im vertrauenswürdigen StarQuery-Fenster, welche Quellen und Aktionen zum Auftrag gehören. Der Host setzt diese Identität bei jedem Aufruf ein. Die API verknüpft bestehende Nutzerrechte, Projektregel, Quellfähigkeiten, Freigabe und Modus. Namen, Server-URLs oder eine vom Agenten gelieferte Benutzer-ID können den Bereich nicht erweitern. Rechte und Gültigkeit vor jeder Aktion und jedem Abruf von Resultaten erneut prüfen, auch bei wiederaufgenommenen Threads.

| Gruppe | Beispiele für Werkzeuge | Bestehender Anknüpfungspunkt |
| --- | --- | --- |
| Kontext | `list_sources`, `describe_table`, `list_relations`, `inspect_result` | [Quellenregistry](packages/backend/src/datasources/registry.ts), Schema, gefilterte Ergebnisreferenzen |
| Abfragen | `propose_query`, `aggregate`, `run_query`, `cancel_query`, `explain` | [SQL-Ausführung](packages/backend/src/datasources/shared-sql/execution.ts), Dialekt, gebundene Parameter, Query-ID |
| Änderungen | `prepare_changes`, `apply_changes`, `verify_changes` | Grid-Änderungen und [SQL-Sitzungen](packages/backend/src/datasources/shared-sql/sessions.ts), ergänzt um Konfliktprüfung |
| Andere Quellen | `find_documents`, `inspect_key`, `search_index`, `list_objects` | MongoDB, Redis, Elasticsearch, S3/MinIO je nach Fähigkeiten und Rechten |
| Arbeitsbereich | `open_query`, `show_rows`, `save_query`, `render_artifact` | [Workspace-Aktionen](packages/frontend/src/services/workspace-actions.ts), Query Library und Vue-Komponenten |
| Administration | Schemaoperationen, Backups, Quellenkonfiguration, Rollenverwaltung | Getrennt aktivierbare Gruppen mit eigenen Rechten und Protokoll. Geheimnisse gibt der Nutzer in vertrauenswürdige Formulare ein. |

Die gesamte fachliche API kann so schrittweise abgedeckt werden. Pro Aktion Eingabeschema, Ergebnisform, benötigtes Recht, Nebenwirkungen, Zeitlimit und erlaubte Modi definieren. Ein Abdeckungstest ordnet jeder API-Operation ein Werkzeug oder eine bewusste Ausnahme wie Anmeldung, Token-Ausgabe oder eigene Rechtevergabe zu. Dem Modell nur passende Werkzeuge der aktiven Quellen anbieten. Kein allgemeines `request(method, url, body)` und kein direkter Treiberzugriff aus dem Agentenprozess.

**Prozessgrenzen.** Unter [Electron](https://www.electronjs.org/docs/latest/tutorial/security) einen eigenen Worker über [main.js](packages/electron/src/main.js) steuern. In [preload.js](packages/electron/src/preload.js) nur benannte Methoden für Status, Start, Abbruch, Freigabe und Ereignisse anbieten, bei IPC das sendende Fenster und den Hauptframe prüfen. Prozesse ohne Shell mit festem Argumentvektor starten. Leeres Arbeitsverzeichnis, minimale Umgebung und isolierte Konfiguration verwenden. [Codex-Einstellungen](https://developers.openai.com/codex/config-reference/) wie `features.shell_tool = false` mit Regeln für Dateien, fremde MCP-Server, Hooks, Websuche, Plugins und Netzwerk kombinieren. Die App muss die effektive Isolation pro unterstützter Version testen. Bei unklarer Isolation keinen Zugang zur Live-API erteilen.

**Desktop und Web.** Bei Electron bleibt der Agent auch für eine entfernte, authentifizierte StarQuery-Instanz auf dem Rechner des Nutzers. Der entfernte Server muss die Agentenregeln selbst unterstützen. Im reinen Browser fehlt ein lokaler Prozessstarter. Später einen bewusst gekoppelten lokalen Begleitprozess mit widerrufbarer Bindung an Benutzer, Server und Browser anbieten. Alternativ kann ein Betreiber isolierte Worker je Nutzer hosten. Keine gemeinsam genutzte CLI-Anmeldung für einen ganzen Server.

## Generative UI mit überprüfbaren Daten

Das Modell schlägt eine Anordnung erlaubter Komponenten und ihre Datenbindungen vor. Die App validiert die Struktur und befüllt sie mit echten Ergebnissen. So kann selbst ein Ergebnis mit vielen Zeilen lokal interaktiv bleiben. Für die acht Bestellungen könnte der Agent diese Ansicht anfordern.

```json
{
  "version": 1,
  "title": "Umsatz nach Ländercode",
  "blocks": [
    { "type": "metric", "result": "summary", "field": "total_eur", "format": "EUR" },
    { "type": "bar", "result": "by_country", "x": "country", "y": "total_eur",
      "onSelect": { "action": "filterGrid", "target": "selection", "field": "country" } },
    { "type": "changePreview", "proposal": "normalize_country" }
  ]
}
```

Die Namen im Beispiel verweisen auf vom Host registrierte, benutzergebundene Resultate und Entwürfe. Nur freigegebene Felder und lokale Aktionen sind zulässig. Keine frei ausführbaren Eventhandler. Die App berechnet Kennzahlen und zeichnet die Grafik. Ein Klick auf eine Zahl zeigt Query, Parameter, Zeitpunkt, Quelle, Umfang und gegebenenfalls Stichprobengröße. Abgelaufene Ergebnisse als solche markieren. Das erneute Laden folgt dem aktuellen Modus.

- **Nativ** für Markdown ohne rohes HTML, CodeMirror-Snippets, Tabellen, Diffs, Diagramme, Parameterformulare und Ausführungspläne. [QuickChart](packages/frontend/src/components/analysis/QuickChart.vue) aggregiert die gewählte Datenmenge vor dem Sortieren und Begrenzen auf maximal 2.000 Punkte. Der Editor zeigt die Anzahl geladener Zeilen und die Datenquelle an.
- **Mermaid** für ER-Diagramme, Datenflüsse und Abhängigkeiten. Erkannte Fremdschlüssel und vermutete Beziehungen getrennt kennzeichnen. [Restriktive Konfiguration](https://mermaid.js.org/config/schema-docs/config.html), keine benutzerdefinierten Direktiven, externen Links oder Callbacks, Größenlimits und bereinigtes SVG. Bei einem Fehler den Quelltext anzeigen.
- **HTML** für druckbare Berichte. Bereinigtes, statisches Dokument in einer [isolierten Vorschau](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe#sandbox) mit restriktiver CSP. Ohne Skripte, externe Ressourcen, Navigation, Formulare, Electron-Bridge oder direkten API-Zugang. Interaktive Steuerelemente bleiben native StarQuery-Komponenten.

### Eine Änderung hat genau einen nachvollziehbaren Auftrag

1. Primärschlüssel, erwartete alte Werte und geplante Änderungen als strukturierten Entwurf erfassen. Der Server erstellt eine befristete Vorschau mit Ziel, Parametern, erwarteter Zeilenzahl und unveränderlicher ID. Bei freiem SQL keine exakte Vorschau versprechen, wenn der Treiber sie nicht liefern kann.
2. Im Modus **Vorschlag** bestätigt der Nutzer genau diese Fassung. Nach jeder Bearbeitung oder Änderung der Auswahl die Vorschau erneuern. Im Modus **Vollzugriff** prüft der Server die passende Freigabe. Die Bestätigung erfolgt in der App, nie durch einen Werkzeugaufruf des Modells.
3. Vor dem Schreiben Rechte, Quellenversion und alte Werte prüfen. Bei unterstützten Treibern eine kurze eigene Transaktion nutzen, Bedingungen beim Update atomar prüfen und bei Abweichung zurückrollen. Keine offene Transaktion während der Nutzer nachdenkt. Weder DDL noch externe Effekte pauschal als rückgängig machbar anzeigen.
4. Pro Auftrags-ID nur einmal anwenden. Betroffene Schlüssel und erwartete Invarianten nachprüfen. Bei Verbindungsverlust den Status als ungeklärt ausweisen, bis das Ergebnis überprüft wurde. Protokoll mit Nutzer, Anbieter, Ziel, Modus, Freigabe, Dauer und Ergebnis führen, sensible Werte aussparen.

## Welche Funktionen sich besonders lohnen

| Priorität | Nutzerwunsch | Was StarQuery daraus macht |
| --- | --- | --- |
| 1 | „Warum ist dieser Balken so hoch?“ | Vom Diagramm zu den zugrunde liegenden Zeilen springen. Ausreißer markieren und dieselbe Auswahl im Chat weiter untersuchen. |
| 1 | „Was hat sich seit gestern geändert?“ | [Ergebnisvergleich](packages/frontend/src/components/analysis/result-data.ts) mit Schlüsselspalte und Erklärungen für hinzugekommene, geänderte und fehlende Datensätze. Die größten Beiträge zur Differenz rechnerisch belegen. |
| 1 | „Diese Query ist langsam.“ | Ausführungsplan erklären, alternative Query erzeugen, Resultate auf Gleichheit prüfen und erst dann Laufzeiten vergleichen. Tatsächliche Ausführungen wie `EXPLAIN ANALYZE` unterliegen den Ausführungsrechten. |
| 2 | „Bei uns gilt ein Kunde erst ab der ersten bezahlten Bestellung als aktiv.“ | Bestätigte Definition im Projektglossar mit Eigentümer, Version und Beispielabfrage speichern. Künftige Antworten zeigen die verwendete Definition. |
| 2 | „Mach daraus das Monatsreporting.“ | Analyse als parametrisiertes SQL-Notebook mit Filtern, Diagramm und HTML-Export speichern. Eine Aktualisierung läuft mit den Rechten des Betrachters und braucht bei festen Abfragen keinen neuen Modellaufruf. |
| 2 | „Kann ich diese Spalte umbenennen?“ | Abhängigkeiten aus Fremdschlüsseln, Views und gespeicherten Abfragen als Mermaid-Grafik zeigen. Ungeprüfte Verwendungen ausweisen, Migration und Tests als Entwurf anlegen. |
| 3 | „Welche Bestellungen fehlen im Suchindex?“ | Schlüssel aus PostgreSQL und Elasticsearch vergleichen, Abweichungen gruppieren und eine gezielte Korrektur vorschlagen. Datenübertragung zwischen Quellen getrennt autorisieren. |
| 3 | „Prüfe das jeden Morgen.“ | Bestätigte Abfrage mit Schwellwert, Empfänger und Ablaufzeit als Regel speichern. Nur bei Abweichung die betroffenen Zeilen für eine neue Untersuchung anbieten. |

Ein späterer **externer MCP-Zugang** kann denselben Katalog in einem bereits geöffneten Codex- oder Claude-Code-Projekt verfügbar machen. Beispiel „Prüfe die Migration aus meinem Branch gegen das Staging-Schema“. Eigene Freigabe, standardmäßig nur Metadaten, keine Vermischung mit internen StarQuery-Threads.

## Reihenfolge für die Umsetzung

1. **Durchgängiger Prototyp auf dem Desktop.** In [tabs.ts](packages/frontend/src/types/tabs.ts) den Typ `agent.chat` ergänzen. Ein Pinia-Store pro Workspace verwaltet Threads unabhängig vom [Tab-Store](packages/frontend/src/stores/tabs-store.ts). [HomeView.vue](packages/frontend/src/views/HomeView.vue) zeigt dieselbe Chat-Komponente als Tab oder angedockte Seitenleiste. Codex starten, Schema oder markiertes Ergebnis explizit anhängen, Vorschlag als SQL und Grafik zurückgeben. „Im Editor öffnen“ nutzt `openSql`. Noch keine automatische Ausführung.
2. **Gemeinsame Werkzeuge und zweiter Anbieter.** Serverseitige Regeln, lokale API-Absicherung, Weg für Benutzerfreigaben, begrenzte Abfragen und Abbruch umsetzen. MCP mit Codex und Claude Code gegen dieselben Vertragstests prüfen. Zunächst PostgreSQL und SQLite, anschließend weitere Treiber je Fähigkeit. Analysemodus sowie Mermaid und statische Berichte ergänzen.
3. **Vollzugriff zuerst auf Testdaten.** Strukturiertes Update über Primärschlüssel mit Konflikterkennung, Transaktion, Nachprüfung und Protokoll. Weitere Operationen pro Treiber freischalten. Danach externe Server, zusätzliche Datenquellen und eigenständige Berichte ausbauen.

**Abnahme für den ersten echten Ablauf.** Den [lokalen Testbestand](README.md#full-development-stack) und zusätzliche synthetische Ländercodes verwenden. Eine Auswahl erzeugt in beiden Chatansichten dieselbe Grafik. Ohne Bestätigung läuft im Vorschlagsmodus keine neue Query. Ein Reader erhält auch über Werkzeuge keinen Zugang zu freiem SQL. Ein manipulierter Tabellenwert darf keine Aktion auslösen. Eine zwischenzeitlich geänderte Zeile meldet einen Konflikt. Doppelklick, Abbruch, Profilwechsel, abgelaufene Referenzen und verlorene Verbindung führen zu keiner stillen zweiten Ausführung.

Die dafür nötigen Vorarbeiten zu Vorschau, Optimistic Locking, Lesemodus, Zeitlimits und Notebooks passen zum bestehenden [Backlog](TODOS.md).
