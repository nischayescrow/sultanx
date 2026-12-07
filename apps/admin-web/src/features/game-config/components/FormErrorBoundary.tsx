import { Component, type ErrorInfo, type ReactNode } from "react";
import Alert from "@mui/material/Alert";

type Props = {
  /** Clears the error when it changes (the payload being edited). */
  resetKey: unknown;
  children: ReactNode;
};

type State = { error: Error | null };

/**
 * Keeps a config form that cannot draw its payload (JSON pasted under "Edit
 * as JSON", e.g. an older version with a value the game no longer has) from
 * blanking the whole page. The JSON editor still works and the game still
 * validates the payload on save.
 */
class FormErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Config form could not render this payload", error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <Alert severity="error">
          The form can&apos;t show this value: {this.state.error.message}. Turn on Edit as JSON to fix
          it, or use Discard changes to go back to the live version.
        </Alert>
      );
    }
    return this.props.children;
  }
}

export default FormErrorBoundary;
