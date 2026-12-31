import "./platform/runtime-compat.js";
import "./app.css";

// EMP handles its own version updates. Do not run WeChat's update manager.
export default function App({ children }) {
  // Keep Taro's page container mounted even during slow storage reads.
  return children;
}
