export const metadata = { title: "Privacy · Cerebro" };

export default function Privacy() {
  return (
    <main className="wrap" style={{ maxWidth: 680 }}>
      <h1 style={{ fontSize: 20 }}>Privacy</h1>
      <p>
        Cerebro (formerly Claude GPT Relay) is a private, single user memory service. It stores the notes that Claude and a private ChatGPT GPT save on behalf
        of its owner, in the owner&apos;s own database. Nothing is shared with anyone else, sold, or used for advertising. Every request needs
        a secret token. Cerebro refuses to store passwords, keys, and card, bank or government ID numbers.
      </p>
    </main>
  );
}
