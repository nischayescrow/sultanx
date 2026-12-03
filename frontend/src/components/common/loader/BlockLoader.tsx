import CircularProgress from "@mui/material/CircularProgress";

const BlockLoader = ({ fullHeight }: { fullHeight?: boolean }) => {
  return (
    <div
      className={`min-w-full ${fullHeight ? "h-[calc(100dvh-64px)]" : "min-h-full"} z-50 absolute inset-0 flex justify-center items-center bg-[var(--surface-lo)]`}
    >
      <div>
        <CircularProgress
          size="40px"
          sx={{
            "&.MuiCircularProgress-root": {
              animationDuration: "500ms",
            },
          }}
        />
      </div>
    </div>
  );
};

export default BlockLoader;
