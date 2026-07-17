import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import { Controller, useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import {
  LoginSchema,
  type LoginSchemaType,
} from "../features/auth/schemas/auth.schema";
import { zodResolver } from "@hookform/resolvers/zod";
import InputAdornment from "@mui/material/InputAdornment";
import { IoEye, IoEyeOff } from "react-icons/io5";
import { useState } from "react";
import { login } from "../features/auth/services/auth.service";
import { useDispatch } from "react-redux";
import { mapAuthSessionUser, setUser } from "../features/user/user.slice";
import toast from "react-hot-toast";
import {
  startLoading,
  stopLoading,
} from "../components/common/loader/loader.slice";

const Login = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [loginPassEye, setLoginPassEye] = useState(true);
  let {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginSchemaType>({
    resolver: zodResolver(LoginSchema),
    defaultValues: {
      email: import.meta.env.VITE_DEFAULT_ADMIN_EMAIL!,
      password: import.meta.env.VITE_DEFAULT_ADMIN_PASSWORD!,
    },
  });

  const handleLogin = async (data: LoginSchemaType) => {
    dispatch(startLoading());
    const loginRes = await login(data);
    setTimeout(() => dispatch(stopLoading()), 500);

    if (loginRes && loginRes.status === 200) {
      dispatch(
        setUser({
          access_token: loginRes.data.access_token,
          data: mapAuthSessionUser(loginRes.data.data),
        }),
      );
      toast.success(loginRes.data?.message);
      navigate("/dashboard");
    }
  };

  const handleLoginEye = () => {
    setLoginPassEye(!loginPassEye);
  };

  return (
    <div className="myContainer flex-1 flex justify-end items-center">
      <div className="w-lg ">
        <div className="flex flex-col items-center gap-y-1 mb-7">
          <p className="text-4xl font-bold text-white">DriftKing</p>
          <p className="text-xl text-white">Admin Panel</p>
        </div>
        <form
          className=" p-7 bg-white rounded-sm shadow-md"
          onSubmit={handleSubmit(handleLogin)}
        >
          <div className="mb-10 flex flex-col items-center gap-y-1">
            <p className="text-lg font-semibold text-blue-800">Welcom Back!</p>
            <p className="font-medium text-slate-400">
              Sign in to continue to DriftKing
            </p>
          </div>

          {/* Email */}
          <div className="mb-3">
            <Controller
              name="email"
              control={control}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="text"
                    fullWidth
                    size="small"
                    label="Email"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {errors.email ? errors.email.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          {/* Password */}
          <div className="mb-5">
            <Controller
              name="password"
              control={control}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    fullWidth
                    size="small"
                    label="Password"
                    type={loginPassEye ? "text" : "password"}
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    slotProps={{
                      input: {
                        endAdornment: (
                          <InputAdornment position="start">
                            <button
                              type="button"
                              className="block p-2 text-xl text-black cursor-pointer"
                              onClick={handleLoginEye}
                            >
                              {loginPassEye ? <IoEyeOff /> : <IoEye />}
                            </button>
                          </InputAdornment>
                        ),
                      },
                    }}
                    sx={{
                      "& .MuiOutlinedInput-root": {
                        paddingRight: 0,
                      },
                    }}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {errors.password ? errors.password.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-7">
            <Button fullWidth type="submit" variant="contained">
              Sign in
            </Button>
          </div>

          {/* <p className="flex justify-center items-center gap-1">
            <span className="text-sm font-semibold">
              Don't have an account ?
            </span>
            <NavLink
              to="/signup"
              className="text-sm font-semibold underline text-blue-700"
            >
              Signup
            </NavLink>
          </p> */}
        </form>
      </div>
    </div>
  );
};

export default Login;
