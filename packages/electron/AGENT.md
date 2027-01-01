# StarQuery Desktop · Agent

## Erste Unterhaltung

Alle Anbieter sind optional. Bei einer neuen Installation ist **No provider** aktiv. StarQuery startet erst nach der Auswahl eine CLI. Du kannst in **Settings → Providers** jederzeit zwischen Aufträgen zu **No provider** zurückkehren.

1. Wähle eine lokale CLI aus der [Einrichtungsanleitung](../../docs/guide/electron.md#connect-the-desktop-agent). Für Codex verwendest du `codex login`, für Claude Code `claude auth login`, für OpenCode bei Bedarf `opencode auth login` und für Antigravity `agy login`. Codex braucht eine Anmeldedatei in `$CODEX_HOME/auth.json` oder `~/.codex/auth.json`.
2. Starte die Desktop-App nach Änderungen am Hauptprozess oder Preload vollständig neu. Im Repository geht das mit `pnpm --dir packages/electron start`. Der Browser bietet keinen lokalen Agenten.
3. Wähle den Anbieter unter **Settings → Providers**. **Detected** bedeutet, dass StarQuery die Programmdatei gefunden hat. Über **Choose executable** lässt sich eine vertrauenswürdige Datei auswählen. StarQuery merkt sich den Pfad je Anbieter. **Auto-detect** kehrt zur automatischen Suche zurück. Nach einer Anmeldung verbindet **Reconnect** die CLI erneut.
4. **Agent** in der Tableiste öffnet den Chat als Tab über die ganze Arbeitsfläche mit eingeklappter Chatliste. Über **Chat history** blendest du sie ein. **Ask agent** über ⌘K bzw. Strg+K öffnet die Seitenleiste. Modell und verfügbare Reasoning-Stufen wählst du im Eingabebereich. **Settings → Agent defaults** speichert Vorgaben für Modell und Reasoning je Anbieter. Eigene Anweisungen gelten für alle Anbieter.
5. Frage beispielsweise „Welche Quellen haben wir? Suche eine Tabelle mit Umsätzen, zeige eine Stichprobe als Balkendiagramm und entwirf eine Abfrage für die Summe pro Land.“ StarQuery zeigt die Datenquelle und den Umfang der geladenen Werte an. **Open in editor** öffnet den Entwurf bei vorhandenen Schreibrechten.

## Eingabe und Vorschau

- Tippe `@`, um Datenquellen, Tabellen, gespeicherte SQL-Skripte, virtuelle Views, offene SQL-Editoren, Ergebnisse und Interfaces im aktuellen Projekt zu finden. Mit ↑ und ↓ navigierst du, mit Tab oder Enter übernimmst du einen Treffer. Esc schließt die Liste. Bei `@Demo.sales` erhält der Agent den Verweis auf die ausgewählte Tabelle. Für die Suche werden Namen und Metadaten gelesen. Zeilen kann der Agent danach gemäß den Zugriffseinstellungen abfragen. Im Modus **Attachments** werden nur vorhandene Anhänge vorgeschlagen.
- `/` bietet bearbeitbare Vorlagen wie `/chart`, `/sql`, `/compare`, `/review`, `/schema`, `/mermaid`, `/csv`, `/dashboard`, `/workflow` und `/explain` an. Du kannst im Entwurf weitere Verweise einfügen. Erst das Absenden startet die Aufgabe.
- Bei **Usage** unter der Eingabe siehst du die vom Provider gemeldeten Kontingente und Rücksetzzeiten. Die Prozentangabe in der Kurzansicht zeigt den verbleibenden Anteil. Die Detailansicht trennt ihn von der Tokenzahl der aktuellen Provider-Sitzung. Nach einer Neuverbindung kann die Zählung neu beginnen.
- Codeblöcke lassen sich kopieren. Für Mermaid, HTML, SVG, CSV, TSV und JSON kannst du zwischen Quelltext und Vorschau wechseln. HTML und SVG sind statisch und bleiben in einer isolierten Vorschau. StarQuery entfernt Skripte und aktive Inhalte. Mermaid unterstützt hier keine Klickaktionen oder Konfigurationsdirektiven. CSV und TSV verwenden die erste Zeile als Kopfzeile und bieten **Chart** an.
- Probiere „Zeige den monatlichen Umsatz nach Region als gestapelte Fläche in Euro für @Demo.sales“. **Edit** öffnet den Diagramm-Editor. **Apply changes** übernimmt die Änderung in den Chat. Aus Ergebnistabellen erzeugt **Chart** weitere Diagramme. Ein Klick auf einen Datenpunkt zeigt die zugehörigen Zeilen. Diagramme aus einer Stichprobe beziehen sich nur auf diese Werte. Für vollständige Monatswerte kannst du den Agenten um eine Gruppierung in SQL bitten.

## Chats und Verlauf

- **New chat** eröffnet ein separates Gespräch. In der Chatliste lassen sich Unterhaltungen suchen, anheften, umbenennen und löschen. **Open as tab** und **Dock right** verschieben die aktuelle Unterhaltung. Bis zu vier Chats können gleichzeitig arbeiten. Jeder hat seinen eigenen Prozess und MCP-Endpunkt.
- **Settings → Privacy → Save new chats** ist standardmäßig aktiv. StarQuery speichert Gespräche mit Entwürfen, Anhängen, Diagrammen und angezeigten Ergebnissen lokal in IndexedDB, getrennt nach Server, Projekt und Nutzer. Es gibt keine zusätzliche Verschlüsselung durch StarQuery. Temporäre Gespräche werden beim Wechsel des Workspace oder beim Beenden verworfen.
- Beim Wechsel des Anbieters bleiben bisherige Antworten sichtbar. Für den Kontext verwendet StarQuery nur Nachrichten desselben Anbieters und desselben Zugriffsbereichs (Workspace oder Attachments). Nach einem Neustart oder der Freigabe eines inaktiven Prozesses übergibt StarQuery bis zu 31.000 Zeichen der letzten abgeschlossenen Fragen, Antworten und SQL-Entwürfe. Claude Code und Antigravity erhalten diesen Verlauf bei jeder Nachricht. Gespeicherte Ergebniszeilen und Anhänge werden dabei nicht automatisch erneut angehängt. Ausstehende Ausführungen werden nie automatisch wiederholt.

## Vorschlag und Vollzugriff

Unten im Eingabefeld eines Workspace-Chats kannst du den Modus wechseln.

- **Suggest** ist der Standard. Der Agent schlägt SQL vor. Bei einem Ausführungswunsch zeigt StarQuery die Quelle und den SQL-Text. **Run once** führt diesen Text einmal aus. Für Interface-Entwürfe gibt es eine Vorschau und eine Schaltfläche zum Speichern. **Decline** lehnt den jeweiligen Vorschlag ab.
- **Full access** erlaubt dem Agenten, SQL direkt auszuführen und Interface-Entwürfe zu erstellen und zu bearbeiten. SQL kann Daten ändern oder löschen. Es gelten die vorhandenen Rechte für alle Quellen im aktiven Projekt und die Einstellungen unter **Workspace access**. In als Produktion markierten Projekten bestätigst du den Vollzugriff einmal beim Einschalten. Die ausgeführten Aktionen erscheinen im Chat.
- Vollzugriff gilt pro Chat und Sitzung. Neue Chats starten in **Suggest**. Ein Neustart, ein Workspace- oder Umgebungswechsel, das Trennen des Providers und der Wechsel zu **Attachments** beenden die Freigabe. Die Auswahl einer Datenquelle im Chat setzt nur den Fokus.
- Das Umschalten auf **Full access** gilt ab der nächsten Nachricht. Offene Vorschläge bleiben unbestätigt. Zurückschalten auf **Suggest** stoppt einen laufenden Auftrag mit Vollzugriff. **Stop** fordert den Abbruch an. Bereits ausgeführte Änderungen können bestehen bleiben.

## Workspace und Freigaben

- Standardmäßig steht **Workspace** für das aktive Projekt. Die Quellenauswahl setzt den Fokus. Der Agent kann alle lesbaren Quellen dieses Projekts entdecken, Tabellen suchen, Schemas lesen, gespeicherte SQL-Einträge und offene SQL-Editoren untersuchen, geladene Ergebnisse auswerten, Interfaces lesen und Änderungen vorschlagen und Ressourcennamen anderer Quellen durchsuchen. [Die Implementierung](../frontend/src/services/agent-workspace.ts) nutzt den angemeldeten Client und feste StarQuery-Routen.
- **Settings → Workspace access** steuert die Vorgabe für neue Chats, den Zugriff auf offene SQL-Texte und Stichproben, das Zeilenlimit und SQL-Anfragen. Pro Stichprobe sind 25 Zeilen voreingestellt. Unter **Privacy** greift die Spaltenmaskierung auch bei neu abgerufenen Ergebniszeilen. Inhalte können an den Modellanbieter gehen.
- Freies SQL erfordert Schreibrechte. In **Suggest** gilt bei als Produktion markierten Projekten zusätzlich die Produktionsabfrage. Wenn **Read table and result samples** ausgeschaltet ist, erhält der Agent aus der SQL-Ausführung nur die Anzahl der Ergebniszeilen oder betroffenen Datensätze.
- Im Eingabebereich schaltet **Workspace** auf **Attachments** um. In diesem Modus stehen nur explizite Anhänge und der SQL-Dialekt als Datenkontext zur Verfügung. Die Büroklammer fügt ein Schema hinzu, **Ask agent about selection** übernimmt markierte Zellen, das Sternsymbol im SQL-Editor die Auswahl oder den gesamten Text.
- Pro Nachricht gelten maximal 10 Anhänge mit zusammen 64 KiB, eine Zellenauswahl bis 100 Zeilen × 100 Spalten und ein SQL-Text. Eine neue Auswahl ersetzt die vorige im Entwurf. Die Daten werden beim Anhängen eingefroren. Die Maskierung des Grids gilt für die zu diesem Zeitpunkt maskierten Spalten. SQL-Literale, verschachtelte Werte und Freitext können sensible Inhalte enthalten.
- Der lokale Prozess kann Nachrichten und freigegebene Inhalte an den Modellanbieter übermitteln. Frühere Antworten und bereits gelesene Anhänge können im Gesprächskontext bleiben, auch nachdem der Werkzeugzugriff endet. Für eine separate Aufgabe einen neuen Chat starten.
- Codex verwendet den [App Server](https://developers.openai.com/codex/app-server/), OpenCode das [Agent Client Protocol](https://opencode.ai/docs/acp/). [Claude Code](https://code.claude.com/docs/en/cli-reference) und die [Antigravity CLI](https://antigravity.google/docs/cli/headless/) streamen JSON-Ereignisse. Die globale MCP-Konfiguration bleibt unverändert. Die jeweilige CLI kann eigene Daten speichern.
- Der [MCP-Server](src/agent/mcp.mts) läuft im Hauptprozess auf einem zufälligen Loopback-Port mit eigenem Sitzungstoken. So braucht die gepackte App für MCP keinen zweiten Node-Prozess. Der integrierte Desktop-Server akzeptiert API-Anfragen mit einem separaten Nachweis, den Electron für das eigene Fenster setzt. Separat gestartete Backend-Server bleiben unverändert.

## Interfaces im Chat

Über **+ → New interface → Build with agent** im Projekt oder **Edit with agent** im geöffneten Dashboard startest du mit einem vorbereiteten Prompt. Im Chat kannst du zum Beispiel schreiben „Erstelle aus sales ein Dashboard mit Umsatz pro Land, Länderfilter und Detailtabelle.“ Mit „Ändere das Diagramm auf der ersten Seite in ein Liniendiagramm“ bearbeitest du den Entwurf weiter.

- **Settings → Workspace access → Interface drafts** gibt dem Agenten im Workspace-Modus Zugriff auf die sichtbaren Layouts, einschließlich SQL, Freitext und ungespeicherter Änderungen. Er erhält die aktuell ausgewählte Seite und Komponente. Die Layoutabfrage enthält weder Ergebniszeilen noch die Freigabeliste oder Versionshistorie.
- **Review changes** zeigt die konkreten Einstellungen. In **Suggest** speicherst du über **Create draft** oder **Save changes**. In **Full access** speichert der Agent den Entwurf direkt. Bei offenen Tabs umfasst das auch bisher ungespeicherte Änderungen. Im Editor kannst du die Übernahme rückgängig machen und den vorherigen Stand speichern. Bei zwischenzeitlichen Änderungen musst du einen aktuellen Vorschlag anfordern.
- **Open interface** öffnet das Dashboard mit Live-Daten. Tabellengebundene Kennzahlen und Diagramme rechnen mit den geladenen Zeilen. Für vollständige Summen kannst du eine aggregierte SQL-Abfrage verwenden. SQL erfordert im Interface eine eigene Ausführungsbestätigung. Veröffentlichung und Freigaben bleiben beim Eigentümer.
- Die [MCP-Werkzeuge](src/agent/tools.mts) heißen `read_interface`, `create_interface` und `update_interface`. Änderungen verwenden Seiten- und Widget-IDs. Ein Update setzt voraus, dass der Agent das Interface im selben Auftrag gelesen hat. Den Abgleich mit dem offenen Editor und der Serverrevision übernimmt [agent-interfaces.ts](../frontend/src/services/agent-interfaces.ts).

## Workflows im Chat

Über **+ → New workflow → Build with agent** oder `/workflow` startest du mit einem Entwurf. Mit `@` wählst du einen gespeicherten Workflow aus. Beispiel für den Chat

> Erstelle einen Workflow, der Bestellungen für eine Kundennummer lädt. Verknüpfe ihn im Kunden-Dashboard mit einem Button pro Tabellenzeile. Nimm die Kundennummer aus der Spalte customer_id.

Der Agent kann den Ablauf über `create_workflow` speichern und über `link_workflow` einen Button hinzufügen. Die Werkzeuge `update_workflow` und `run_workflow` verwenden eine im gleichen Auftrag über `read_workflow` gelesene oder gespeicherte Version. Ein offener Workflow-Editor schützt laufende Bearbeitungen vor dem Überschreiben. **Suggest** zeigt Freigaben für Speichern, Verknüpfen und Ausführen. **Full access** führt diese Aktionen mit deinen Berechtigungen direkt aus. Veröffentlichte Buttons verwenden die neueste gespeicherte Version.

In **Settings → Workspace access** steuerst du **Workflows**, **Interface drafts**, **Allow SQL execution and workflow writes** sowie die Ergebnisfreigabe. Frühere Schreibvorgänge bleiben bei einem Abbruch bestehen. Die [Anleitung zu Variablen und Blöcken](../../docs/guide/interfaces.md) beschreibt die verfügbaren Datenquellen.

## Weiteren Provider ergänzen

1. In [src/agent](src/agent/) einen Adapter für [AgentProvider](src/agent/provider.mts) anlegen. `connect` erhält die private MCP-Adresse und das Token sowie optional den ausgewählten Programmpfad. Den Adapter mit eigener isolierter Konfiguration und einem Status für die UI starten. Vor dem ersten Auftrag prüfen, welche Werkzeuge tatsächlich aktiv sind.
2. Pro Sitzung `run` für Folgemeldungen im selben Thread, Modell, Reasoning, Textfragmente und das Abbruchsignal implementieren. `close` muss Prozess und Ressourcen freigeben. Bei einem Abbruch erst nach Beendigung des bisherigen Auftrags oder Trennung des Prozesses zurückkehren.
3. Den Adapter in `providers` in [desktop.mts](src/agent/desktop.mts) registrieren. Die UI bezieht die Liste über IPC. [Host](src/agent/host.mts), [Werkzeuge](src/agent/tools.mts), [Ereignisse](../types/agent.mts) und [Chat-Store](../frontend/src/stores/agent-store.ts) bleiben anbieterunabhängig.
4. Mit `pnpm --dir packages/electron test` die Tests für Werkzeuggrenzen, Abbruch, Providerwechsel und den CLI-Testprozess ausführen. Die Tests benötigen lokale Ports und kein Modellkonto. Für den neuen Adapter einen eigenen Protokolltest mit Testdaten hinzufügen. Die Tests für Anhänge und Desktop-API laufen mit `pnpm --dir packages/frontend test` und `pnpm --dir packages/backend test`.
