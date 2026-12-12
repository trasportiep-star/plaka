# PLAKA - app per iPhone e computer

App web installabile (PWA): fogli di calcolo, calendario con festivi, to-do con promemoria.

## Installare su iPhone
1. Apri l'indirizzo dell'app in **Safari** (https://trasportiep-star.github.io/plaka/).
2. Tocca il pulsante **Condividi** (il quadrato con la freccia) e scegli **Aggiungi alla schermata Home**.
3. Apri PLAKA dall'icona sulla Home, tocca **Account**, accedi, poi **Attiva notifiche su questo dispositivo** e consenti le notifiche.

## Configurazione del servizio online (una volta sola)
Vedi `supabase/setup.sql` (database e invio programmato) e `supabase/functions/send-reminders/index.ts`
(funzione che invia le notifiche). Le chiavi pubbliche vanno in `config.js`.
