import styles from "./StackDiagram.module.css";

/** Each plate uses the same orthographic projection and transparent canvas. */
export function StackDiagram() {
  return (
    <div className={styles.diagram} role="img" aria-label="Agents run with a local model on your device">
      <div aria-hidden className={styles.machine}>
        <div className={styles.shadow} />
        {["bottom", "board", "lid"].map((part) => (
          <img
            key={part}
            className={styles[part]}
            width="1200"
            height="720"
            src={`/art/stack-${part}.webp`}
            alt=""
            fetchPriority="high"
            draggable={false}
          />
        ))}
      </div>
      <div className={styles.labels}>
        <svg aria-hidden viewBox="0 0 600 540" fill="none">
          <g stroke="currentColor" strokeWidth="1">
            <path d="M398 136 460 74H514" />
            <path d="M176 308 82 402H9" />
            <path d="M422 422 473 473H528" />
          </g>
          {[
            [398, 136],
            [176, 308],
            [422, 422],
          ].map(([x, y]) => (
            <g key={x}>
              <circle cx={x} cy={y} r={8} fill="#ffffff85" stroke="#1f25263b" />
              <circle cx={x} cy={y} r={3.5} fill="#183f38" />
            </g>
          ))}
        </svg>
        <span className={styles.agents}>Agents</span>
        <span className={styles.model}>Local model</span>
        <span className={styles.device}>Your device</span>
      </div>
    </div>
  );
}
