import { type ReactNode } from "react";
import carImage from "../../assets/images/signin-car.webp";

/**
 * Sign-in ground (UX2). The old photo carried third-party brand marks; it is
 * replaced by the game's own car render (Admin canvas 8 `assets/cars/car-03-2`,
 * Royal skin) on the boards' dark / gold ground.
 */
const AuthLayout = ({ children }: { children: ReactNode }) => {
  return (
    <div className="sx-auth flex-1 flex overflow-y-auto relative">
      <img src={carImage} alt="" aria-hidden className="sx-auth-car" />
      <div className="relative flex-1 flex">{children}</div>
    </div>
  );
};

export default AuthLayout;
