import type { ComponentProps } from 'react';
import styles from './Select.module.css';

interface Props extends Omit<ComponentProps<'select'>, 'className'> {
  options: readonly (readonly [value: string | number, name: string | number])[];
}

export function Select({ options, ...rest }: Props) {
  return (
    <select className={styles.select} {...rest}>
      {options.map(([value, name]) => (
        <option key={value} value={value}>
          {name}
        </option>
      ))}
    </select>
  );
}
