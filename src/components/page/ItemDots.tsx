import { Ellipsis } from 'lucide-react';
import { useRef } from 'react';
import type { ItemAt } from '@lacrax/state/context';
import { useItemMenu } from '@lacrax/state/useItemMenu';
import { IconButton } from '@lacrax/components/ui/IconButton';

// Opens what can be done with something: the same as pressing it with the right button.
export function ItemDots({
  item,
  name,
  className,
}: {
  item: ItemAt;
  name: string;
  className?: string;
}) {
  const { isOpen, ask } = useItemMenu(item);
  // Pressing outside of the menu closes it, and this is outside: it would open again.
  const wasOpen = useRef(false);
  return (
    <IconButton
      name={name}
      className={className}
      aria-haspopup="menu"
      aria-expanded={isOpen}
      onPointerDown={() => (wasOpen.current = isOpen)}
      onClick={(e) => {
        if (!wasOpen.current) ask(e.currentTarget);
        wasOpen.current = false;
      }}
    >
      <Ellipsis size={16} />
    </IconButton>
  );
}
