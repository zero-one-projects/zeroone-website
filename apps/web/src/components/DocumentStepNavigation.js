import '../quotations.css';

export default function DocumentStepNavigation({ label, steps, activeStep, onSelect }) {
  return <nav className="quotation-step-nav" aria-label={label}>
    <ol>{steps.map((name, index) => <li key={name}>
      <button type="button" aria-current={index === activeStep ? 'step' : undefined}
        className={index === activeStep ? 'is-active' : index < activeStep ? 'is-complete' : ''}
        onClick={() => onSelect(index)}>
        <span className="quotation-step-number">{index + 1}</span><span>{name}</span>
      </button>
    </li>)}</ol>
  </nav>;
}
