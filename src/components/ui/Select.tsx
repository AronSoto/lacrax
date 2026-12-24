import type { ComponentProps } from 'react';
import styles from './Select.module.css';

interface Props extends Omit<ComponentProps<'select'>, 'className'> {
  options: readonly (readonly [value: string | number, name: string | number])[];
  variant?: 'quiet';
}

export function Select({ options, variant, ...rest }: Props) {
  return (
    <select className={styles.select} data-variant={variant} {...rest}>
      {options.map(([value, name]) => (
        <option key={value} value={value}>
          {name}
        </option>
      ))}
    </select>
  );
}
