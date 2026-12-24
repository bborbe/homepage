import { useEffect, useRef, useState } from "react";

const COLOURS = [
  { id: "teal", label: "Keep teal" },
  { id: "orange", label: "Go orange" },
  { id: "violet", label: "Try violet" },
] as const;
type Colour = (typeof COLOURS)[number]["id"];
type Step = "open" | "working" | "question" | "done";

const FILE: Record<Step, { status: string; assignee: string }> = {
  open: { status: "next", assignee: "nobody yet" },
  working: { status: "in progress", assignee: "design-agent" },
  question: { status: "needs a decision", assignee: "you" },
  done: { status: "completed", assignee: "design-agent" },
};

export function Handoff() {
  const [step, setStep] = useState<Step>("open");
  const [colour, setColour] = useState<Colour>("teal");
  const panel = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  useEffect(() => {
    if (step !== "working") return;
    const timer = setTimeout(() => setStep("question"), 1500);
    return () => clearTimeout(timer);
  }, [step]);

  // Follow the task with the keyboard focus, but never on first load.
  useEffect(() => {
    if (started.current) panel.current?.focus({ preventScroll: true });
  }, [step]);

  const go = (next: Step) => {
    started.current = true;
    setStep(next);
  };
  const decide = (next: Colour) => {
    document.documentElement.dataset.accent = next;
    setColour(next);
    go("done");
  };
  const reset = () => {
    delete document.documentElement.dataset.accent;
    setColour("teal");
    go("open");
  };

  const file = FILE[step];
  return (
    <section aria-labelledby="handoff">
      <h2 id="handoff">Take my seat for a minute</h2>
      <p className="lead">
        My tasks are Markdown files. Each one has an assignee: a person or an AI agent. Agents do what they can, and the
        questions they can't answer come to me. Here is one about this page.
      </p>
      <div className={`desk step-${step}`}>
        <div className="file">
          <p className="file-name">pick-an-accent-colour.md</p>
          <dl>
            <div><dt>status</dt><dd key={file.status}>{file.status}</dd></div>
            <div><dt>assignee</dt><dd key={file.assignee}>{file.assignee}</dd></div>
          </dl>
          <p className="file-title"># Pick an accent colour for this homepage</p>
          <ul>
            <li className={step === "question" || step === "done" ? "ok" : ""}>Find colours that are easy to read</li>
            <li className={step === "done" ? "ok" : ""}>Choose one</li>
          </ul>
        </div>
        <div className="panel needs-js" ref={panel} tabIndex={-1} aria-live="polite">
          {step === "open" && (
            <>
              <p className="say">This task needs someone. Give it to an agent?</p>
              <div className="actions">
                <button className="primary" onClick={() => go("working")}>Assign to an agent</button>
              </div>
            </>
          )}
          {step === "working" && <p className="say working">The agent is checking colours<i /><i /><i /></p>}
          {step === "question" && (
            <>
              <p className="who">design-agent asks you</p>
              <p className="say">Three colours are easy to read in light and dark mode. Which one feels right is up to you.</p>
              <div className="actions">
                {COLOURS.map((c) => (
                  <button key={c.id} onClick={() => decide(c.id)}><i className={`dot ${c.id}`} />{c.label}</button>
                ))}
              </div>
            </>
          )}
          {step === "done" && (
            <>
              <p className="who">Done</p>
              <p className="say">
                {colour === "teal" ? "Teal stays." : `This page is ${colour} now.`} You made one decision, and the agent
                did the rest. That's how I like to work.
              </p>
              <div className="actions"><button onClick={reset}>Start again</button></div>
            </>
          )}
        </div>
        <p className="no-js">An agent takes the task, checks which colours are easy to read and asks me to choose one. I answer, and it finishes the job.</p>
      </div>
      <p className="note">A small simulation. No real agent runs here.</p>
    </section>
  );
}
