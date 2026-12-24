import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { chat } from './lan';
import { Btn, Glyph, Paper } from './paper';
import type { Salon } from './salon';
import { tr } from './text';

/** Discussion du salon. Les messages passent aussi en bulles au-dessus des marionnettes ; ici, on relit et on écrit. */
export function Chat({ s }: { s: Salon }): JSX.Element {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const log = useRef<HTMLOListElement>(null);
  const lines = chat.value;
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [lines, open]);
  const send = (): void => {
    if (!text.trim()) return;
    s.room?.conn.chat(text.trim());
    setText('');
  };
  return (
    <div class="m-causette" onFocusCapture={() => setOpen(true)} onBlurCapture={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOpen(false)}>
      {open && (
        <Paper class="m-fil-causette" seed={131} skew={4}>
          <ol ref={log} aria-live="polite">
            {lines.length === 0 && <li class="vide">{tr('chat.empty')}</li>}
            {lines.map((m) => <li key={m.id}><b>{m.name}</b> {m.text}</li>)}
          </ol>
        </Paper>
      )}
      <Glyph name="chat" size={2.25} />
      <input
        type="text" value={text} maxLength={200} placeholder={tr('chat.placeholder')} aria-label={tr('chat.placeholder')} spellcheck={false} autocomplete="off"
        onInput={(e) => setText(e.currentTarget.value)} onKeyDown={(e) => {
          if (e.key === 'Enter') send();
          // Un premier Échap range la discussion ; le suivant proposera de quitter le salon.
          else if (e.key === 'Escape') {
            e.stopPropagation();
            e.currentTarget.blur();
          }
        }}
      />
      <Btn size="petit" onClick={send}>{tr('chat.send')}</Btn>
    </div>
  );
}
