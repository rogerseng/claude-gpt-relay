export const metadata = { title: "Privacy · Claude GPT Relay" };

export default function Privacy() {
  return (
    <main className="wrap" style={{ maxWidth: 680 }}>
      <h1 style={{ fontSize: 20 }}>Privacy</h1>
      <p>
        Claude GPT Relay is a private, single user memory service. It stores the notes that Claude and a private ChatGPT GPT save on behalf
        of its owner, in the owner&apos;s own database. Nothing is shared with anyone else, sold, or used for advertising. Every request needs
        a secret token. Relay refuses to store passwords, keys, and card, bank or government ID numbers.
      </p>
    </main>
  );
}
