"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { z } from "zod";
import { Badge, Button, Input, Textarea } from "@/components/ui";
import { formatDate } from "@/lib/format";
import {
  wunschSchema,
  type Wunsch,
  type WunschArt,
  type WunschStatus,
} from "@/lib/wuensche/schema";

const ARTEN: { wert: WunschArt; label: string }[] = [
  { wert: "wunsch", label: "Wunsch" },
  { wert: "problem", label: "Problem" },
];

const STATUS: Record<
  WunschStatus,
  { label: string; variant: "gold" | "green" | "warm" }
> = {
  offen: { label: "Offen", variant: "gold" },
  umgesetzt: { label: "Umgesetzt", variant: "green" },
  nicht_geplant: { label: "Nicht geplant", variant: "warm" },
};

const NETZWERKFEHLER =
  "Keine Verbindung. Ihr Text bleibt hier stehen, bitte versuchen Sie es erneut.";

type Feldfehler = { titel?: string[]; text?: string[] };

export default function WuenscheClient() {
  const [art, setArt] = useState<WunschArt>("wunsch");
  const [titel, setTitel] = useState("");
  const [text, setText] = useState("");
  const [feldfehler, setFeldfehler] = useState<Feldfehler>({});
  const [sendefehler, setSendefehler] = useState<string | null>(null);
  const [sendet, setSendet] = useState(false);

  const [geladen, setGeladen] = useState<Wunsch[] | null>(null);
  const [ladefehler, setLadefehler] = useState<string | null>(null);
  const [versuch, setVersuch] = useState(0);
  // GitHub führt neue Issues in der Liste verzögert; eben Gesendetes zeigen wir
  // deshalb aus der Antwort der API.
  const [gesendet, setGesendet] = useState<Wunsch[]>([]);

  useEffect(() => {
    let aktuell = true;
    async function laden() {
      try {
        const res = await fetch("/api/wuensche");
        const data = (await res.json()) as {
          wuensche?: Wunsch[];
          error?: string;
        };
        if (!aktuell) return;
        if (res.ok && data.wuensche) setGeladen(data.wuensche);
        else
          setLadefehler(
            data.error ?? "Die Wünsche konnten nicht geladen werden.",
          );
      } catch {
        if (aktuell) setLadefehler("Die Wünsche konnten nicht geladen werden.");
      }
    }
    void laden();
    return () => {
      aktuell = false;
    };
  }, [versuch]);

  async function handleSenden(e: React.FormEvent) {
    e.preventDefault();
    setSendefehler(null);

    const parsed = wunschSchema.safeParse({ art, titel, text });
    if (!parsed.success) {
      setFeldfehler(z.flattenError(parsed.error).fieldErrors);
      return;
    }
    setFeldfehler({});

    setSendet(true);
    try {
      const res = await fetch("/api/wuensche", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = (await res.json()) as { wunsch?: Wunsch; error?: string };
      const neu = data.wunsch;
      if (!res.ok || !neu) {
        setSendefehler(data.error ?? "Der Wunsch konnte nicht gesendet werden.");
        return;
      }
      setGesendet((bisher) => [neu, ...bisher]);
      setTitel("");
      setText("");
      toast.success("Gesendet. Vielen Dank!");
    } catch {
      setSendefehler(NETZWERKFEHLER);
    } finally {
      setSendet(false);
    }
  }

  const wuensche = [
    ...gesendet.filter((g) => !geladen?.some((w) => w.nummer === g.nummer)),
    ...(geladen ?? []),
  ];

  return (
    <div className="space-y-10">
      <form
        onSubmit={(e) => void handleSenden(e)}
        noValidate
        className="space-y-5"
        data-testid="wunsch-formular"
      >
        <div role="group" aria-label="Art der Meldung" className="flex gap-2">
          {ARTEN.map(({ wert, label }) => (
            <Button
              key={wert}
              variant={art === wert ? "primary" : "secondary"}
              size="sm"
              aria-pressed={art === wert}
              onClick={() => setArt(wert)}
              type="button"
            >
              {label}
            </Button>
          ))}
        </div>

        <Input
          label="Titel"
          required
          maxLength={100}
          value={titel}
          onChange={(e) => setTitel(e.target.value)}
          error={feldfehler.titel?.[0]}
        />
        <Textarea
          label="Beschreibung"
          required
          maxLength={5000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          error={feldfehler.text?.[0]}
          hint={
            art === "problem"
              ? "Auf welcher Seite, was haben Sie getan, was ist passiert?"
              : "Wobei würde Ihnen das helfen?"
          }
        />

        <p className="text-sm text-[var(--text-secondary)]">
          Ihr Text wird öffentlich auf GitHub sichtbar. Bitte keine persönlichen
          Angaben. Ihr Name und Ihre E-Mail werden nicht mitgeschickt, nur
          Gerätetyp und App-Version.
        </p>

        {sendefehler && (
          <p
            role="alert"
            className="text-sm text-red-600 dark:text-red-400"
            data-testid="wunsch-sendefehler"
          >
            {sendefehler}
          </p>
        )}

        <Button type="submit" loading={sendet}>
          {art === "problem" ? "Problem senden" : "Wunsch senden"}
        </Button>
      </form>

      <section aria-labelledby="wuensche-liste-titel">
        <h2
          id="wuensche-liste-titel"
          className="font-display text-xl font-bold text-[var(--text-primary)]"
        >
          Bisherige Wünsche
        </h2>

        {wuensche.length > 0 && (
          <ul
            role="list"
            className="mt-3 divide-y divide-[var(--border-base)]"
            data-testid="wuensche-liste"
          >
            {wuensche.map((w) => (
              <li
                key={w.nummer}
                className="flex items-start justify-between gap-4 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text-primary)] break-words">
                    {w.titel}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    {w.art === "problem" ? "Problem" : "Wunsch"} vom{" "}
                    {formatDate(w.erstelltAm)}
                  </p>
                </div>
                <Badge
                  variant={STATUS[w.status].variant}
                  className="shrink-0"
                >
                  {STATUS[w.status].label}
                </Badge>
              </li>
            ))}
          </ul>
        )}

        {ladefehler ? (
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-[var(--text-secondary)]">
            <p role="alert">{ladefehler}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setLadefehler(null);
                setVersuch((v) => v + 1);
              }}
            >
              Erneut laden
            </Button>
          </div>
        ) : geladen === null ? (
          <p className="mt-3 text-sm text-[var(--text-secondary)]">
            Wird geladen…
          </p>
        ) : (
          wuensche.length === 0 && (
            <p className="mt-3 text-sm text-[var(--text-secondary)]">
              Noch keine Wünsche. Schreiben Sie den ersten.
            </p>
          )
        )}
      </section>
    </div>
  );
}
