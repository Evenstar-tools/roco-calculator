import React from "react";

export function View({ catchMove, children, hoverClass, hoverStartTime, hoverStayTime, ...props }) {
  return (
    <div
      data-catch-move={catchMove ? "true" : "false"}
      data-hover-class={hoverClass}
      data-hover-start-time={hoverStartTime}
      data-hover-stay-time={hoverStayTime}
      {...props}
    >
      {children}
    </div>
  );
}

export function Text({ children, ...props }) {
  return <span {...props}>{children}</span>;
}

export function Picker({ children, range, value, mode: _mode, onChange, ...props }) {
  return <label>{children}<select {...props} value={value} onChange={(event) => onChange({ detail: { value: event.target.value } })}>{range.map((text, index) => <option key={text} value={index}>{text}</option>)}</select></label>;
}

export const Button = React.forwardRef(function Button(
  { children, hoverClass, openType, ...props },
  ref,
) {
  return (
    <button
      data-hover-class={hoverClass}
      data-open-type={openType}
      ref={ref}
      type="button"
      {...props}
    >
      {children}
    </button>
  );
});

export function Image({ alt, ...props }) {
  return <img alt={alt} {...props} />;
}

export function Input({
  adjustPosition,
  cursorSpacing,
  confirmType,
  focus,
  onConfirm,
  onKeyboardHeightChange,
  ...props
}) {
  return (
    <input
      autoFocus={focus || undefined}
      data-adjust-position={adjustPosition === false ? "false" : "true"}
      data-cursor-spacing={cursorSpacing}
      data-confirm-type={confirmType}
      data-keyboard-height-handler={
        typeof onKeyboardHeightChange === "function" ? "true" : "false"
      }
      {...props}
      onKeyDown={event => {
        props.onKeyDown?.(event);
        if (event.key === "Enter") onConfirm?.({ detail: { value: event.target.value } });
      }}
    />
  );
}

export function ScrollView({
  children,
  scrollIntoView,
  scrollY,
  showScrollbar: _showScrollbar,
  lowerThreshold: _lowerThreshold,
  onScrollToLower,
  ...props
}) {
  return (
    <div
      data-scroll-into-view={scrollIntoView}
      data-scroll-y={scrollY ? "true" : "false"}
      onScroll={onScrollToLower}
      {...props}
    >
      {children}
    </div>
  );
}

export function Slider({ onChange, activeColor: _activeColor, ...props }) {
  return <input type="range" {...props} onChange={(event) => onChange?.({ detail: { value: Number(event.target.value) } })} />;
}

export function Progress({
  percent,
  active: _active,
  activeMode: _activeMode,
  showInfo: _showInfo,
  ...props
}) {
  return <progress value={percent} max="100" {...props} />;
}
