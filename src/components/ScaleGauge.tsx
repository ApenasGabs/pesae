import React from 'react';
import { BluetoothStatus, WeightUnit } from '../types';
import { formatWeight, formatWeightValue } from '../services/units';
import {
  CheckCircle2,
  Loader2,
  Target,
  AlertTriangle,
  Radio
} from 'lucide-react';

interface ScaleGaugeProps {
  weight: number;
  isStabilized: boolean;
  status: BluetoothStatus;
  targetWeight?: number;
  weightUnit?: WeightUnit;
  deviceName?: string;
  protocol?: string;
  isPassiveScanSupported: boolean;
  errorMessage?: string | null;
  onStartPassiveScan: () => void;
  onConnect?: () => void;
  onDisconnect: () => void;
  onSimulate?: () => void;
}

export const ScaleGauge: React.FC<ScaleGaugeProps> = ({
  weight,
  isStabilized,
  status,
  targetWeight,
  weightUnit = 'kg',
  deviceName,
  isPassiveScanSupported,
  errorMessage,
  onStartPassiveScan,
  onDisconnect
}) => {
  const getStatusBadge = () => {
    switch (status) {
      case 'scanning':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-warning-tint text-warning border border-warning/30">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Procurando balança...
          </span>
        );
      case 'connecting':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-brand-tint text-brand dark:text-text-primary border border-brand/30">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Conectando...
          </span>
        );
      case 'measuring':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-brand-tint text-brand dark:text-text-primary border border-brand/40 animate-pulse">
            <Radio className="w-3.5 h-3.5 animate-pulse text-brand dark:text-text-primary" />
            {deviceName ? `${deviceName}` : 'Escutando... Suba na balança'}
          </span>
        );
      case 'connected':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-success/15 text-success border border-success/30">
            <CheckCircle2 className="w-3.5 h-3.5" /> {deviceName || 'Balança Conectada'}
          </span>
        );
      case 'stabilized':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-success/15 text-success border border-success/30">
            <CheckCircle2 className="w-3.5 h-3.5" /> Peso Estabilizado
          </span>
        );
      case 'error':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-danger-tint text-danger border border-danger/30">
            <AlertTriangle className="w-3.5 h-3.5" /> Falha na conexão
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-bg-app text-text-muted border border-border">
            <span className="w-2 h-2 rounded-full bg-text-muted" /> Balança desconectada
          </span>
        );
    }
  };

  const deltaTarget = targetWeight ? Number((weight - targetWeight).toFixed(1)) : null;
  const isIdle = status === 'disconnected' || status === 'error' || status === 'unsupported';

  return (
    <div className="relative flex flex-col items-center justify-center p-5 sm:p-6 bg-surface border border-border rounded-3xl shadow-sm">
      {/* Top Status & Controls */}
      <div className="w-full flex items-center justify-between mb-4 flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          {getStatusBadge()}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isIdle ? (
            <button
              type="button"
              onClick={onStartPassiveScan}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-brand hover:opacity-90 active:scale-95 text-on-brand font-bold text-xs rounded-xl shadow-sm transition-all"
            >
              <Radio className="w-4 h-4" /> Conectar balança
            </button>
          ) : (
            <button
              type="button"
              onClick={onDisconnect}
              className="px-3.5 py-2 bg-bg-app hover:bg-border/40 text-text-primary border border-border text-xs font-semibold rounded-xl transition-all"
            >
              Desconectar
            </button>
          )}
        </div>
      </div>

      {/* Erro amigável */}
      {errorMessage && (
        <div className="w-full mb-3 p-3 bg-danger-tint border border-danger/30 rounded-2xl text-xs text-danger flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {isIdle && isPassiveScanSupported && (
        <div className="w-full mb-3 p-3 bg-brand-tint/60 border border-brand/30 rounded-2xl text-xs text-text-secondary flex items-start gap-2.5">
          <Radio className="w-4 h-4 text-brand dark:text-text-primary shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-brand dark:text-text-primary">Balança pronta para leitura</p>
            <ol className="list-decimal list-inside text-text-secondary space-y-0.5 mt-1 text-[11px]">
              <li>Toque em <strong className="text-text-primary">Conectar balança</strong> e aceite a permissão de Bluetooth.</li>
              <li>Suba descalço na balança para <strong className="text-text-primary">acender o visor</strong> — o peso aparece automaticamente.</li>
            </ol>
          </div>
        </div>
      )}

      {/* Main Digital Display */}
      <div className="relative my-4 flex flex-col items-center justify-center w-64 h-64 rounded-full border-4 border-border bg-bg-app shadow-inner">
        {/* Animated Ring when Measuring */}
        {status === 'measuring' && (
          <div className="absolute inset-0 rounded-full border-4 border-brand animate-ping opacity-25" />
        )}
        
        {/* Glow */}
        <div className={`absolute inset-4 rounded-full blur-2xl transition-all duration-700 ${
          isStabilized ? 'bg-success/15' : status === 'measuring' ? 'bg-brand/20' : 'bg-transparent'
        }`} />

        <div className="z-10 flex flex-col items-center">
          <span className="text-xs uppercase tracking-widest text-text-muted font-semibold mb-1">
            Massa Corporal
          </span>
          <div className="flex items-baseline">
            <span className="text-5xl font-black tracking-tight text-text-primary font-mono">
              {weight > 0 ? formatWeightValue(weight, weightUnit, 1) : '--.-'}
            </span>
            <span className="text-xl font-bold text-brand dark:text-text-secondary ml-1.5">{weightUnit}</span>
          </div>

          {deltaTarget !== null && targetWeight !== undefined && weight > 0 && (
            <div className="flex items-center gap-1 mt-2 text-xs font-medium text-text-secondary">
              <Target className="w-3.5 h-3.5 text-brand" />
              <span>
                {formatWeight(deltaTarget, weightUnit, { signed: true })} da meta ({formatWeight(targetWeight, weightUnit)})
              </span>
            </div>
          )}
        </div>
      </div>

      <p className="text-xs text-text-muted text-center mt-2 max-w-xs">
        Suba descalço na balança para fechar o circuito elétrico dos sensores metálicos de bioimpedância.
      </p>
    </div>
  );
};
