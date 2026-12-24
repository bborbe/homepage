import { Handoff } from "./Handoff";
import { ThemeSwitch } from "./ThemeSwitch";

export function App() {
  return (
    <div className="page">
      <header className="top">
        <h1>Benjamin Borbe</h1>
        <ThemeSwitch />
      </header>
      <main>
        <section className="intro">
          <p className="headline">I build tools that let people and AI agents work from the same task list.</p>
          <p className="sub">Software engineer in Wiesbaden, Germany. Mostly Go, Rust, Kubernetes and Kafka.</p>
        </section>
        <Handoff />
        <section aria-labelledby="play">
          <h2 id="play">For fun, I build browser games</h2>
          <div className="games">
            <a className="game" href="https://bborbe.github.io/driftline/">
              <svg viewBox="0 0 320 120" aria-hidden="true">
                <path className="track" d="M-10 96 C70 96 84 34 156 34 S250 84 330 40" />
                <path className="line" d="M-10 96 C70 96 84 34 156 34 S250 84 330 40" />
                <rect className="ghost" x="196" y="38" width="30" height="16" rx="5" transform="rotate(24 211 46)" />
                <rect className="solid" x="112" y="33" width="30" height="16" rx="5" transform="rotate(-20 127 41)" />
              </svg>
              <strong>Driftline</strong>
              <span>Chase the ghost of your best lap.</span>
            </a>
            <a className="game" href="https://bborbe.github.io/echo-sky-run/">
              <svg viewBox="0 0 320 120" aria-hidden="true">
                <path className="ground" d="M20 100h110M206 52h94" />
                <rect className="ghost" x="140" y="62" width="24" height="34" rx="8" />
                <rect className="solid" x="140" y="22" width="24" height="34" rx="8" />
                <path className="line" d="M170 34c16-14 34-12 46 8" />
              </svg>
              <strong>Echo Sky Run</strong>
              <span>Stand on an echo of yourself to get higher.</span>
            </a>
          </div>
          <p className="more"><a href="https://bborbe.github.io/games/">All my games</a></p>
        </section>
        <section aria-labelledby="else">
          <h2 id="else">Elsewhere</h2>
          <ul className="links">
            <li><a href="https://github.com/bborbe">GitHub</a><span>my code and projects</span></li>
            <li><a href="https://www.linkedin.com/in/benjamin-borbe-12198a14/">LinkedIn</a><span>work</span></li>
            <li><a href="https://500px.com/p/ben">500px</a><span>my photography</span></li>
          </ul>
        </section>
      </main>
      <footer><a href="/impressum">Impressum</a></footer>
    </div>
  );
}
