"""Train a small rally-value MLP from visible-information replay features."""
import argparse, copy, hashlib, json, math, os, random, time
from collections import Counter
from pathlib import Path
os.environ.setdefault('CUBLAS_WORKSPACE_CONFIG', ':4096:8')
import numpy as np
import torch
from torch import nn

def digest(path): return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def metrics(logits, target, weight):
    loss=nn.functional.binary_cross_entropy_with_logits(logits,target,reduction='none')
    prob=torch.sigmoid(logits)
    return {'bce':float((loss*weight).sum()/weight.sum()),'accuracy':float((((prob>=.5)==(target>=.5)).float()*weight).sum()/weight.sum()),'brier':float((((prob-target)**2)*weight).sum()/weight.sum())}

def main():
    p=argparse.ArgumentParser();p.add_argument('dataset');p.add_argument('output');p.add_argument('--rules-fingerprint',required=True);p.add_argument('--seed',type=int,default=20261110);p.add_argument('--device',choices=['cpu','cuda','mps','auto'],default='cpu');p.add_argument('--max-samples',type=int,default=200000);args=p.parse_args()
    if args.max_samples<300:raise RuntimeError('--max-samples must be at least 300')
    available={'cpu':True,'cuda':torch.cuda.is_available(),'mps':torch.backends.mps.is_available()}
    device=next((d for d in ['cuda','mps','cpu'] if available[d]),'cpu') if args.device=='auto' else args.device
    if not available[device]:raise RuntimeError(f'{device} is not available in this PyTorch installation; use --device cpu or install the matching GPU build')
    out=Path(args.output);out.mkdir(parents=True,exist_ok=True);manifest=json.loads((Path(args.dataset)/'manifest.json').read_text());random.seed(args.seed);np.random.seed(args.seed);torch.manual_seed(args.seed);torch.set_num_threads(4);torch.use_deterministic_algorithms(True)
    limits={'train':int(args.max_samples*.7),'validation':int(args.max_samples*.1),'test':args.max_samples-int(args.max_samples*.8)}
    sampled={s:[] for s in limits};seen={s:0 for s in limits};rng=random.Random(args.seed)
    with (Path(args.dataset)/'samples.jsonl').open() as stream:
        for line in stream:
            row=json.loads(line);split=row['split'];seen[split]+=1
            if len(sampled[split])<limits[split]:sampled[split].append(row)
            else:
                position=rng.randrange(seen[split])
                if position<limits[split]:sampled[split][position]=row
    rows=[r for split in limits for r in sampled[split]]
    groups={};record_sets={}
    for split in ['train','validation','test']:
        subset=[r for r in rows if r['split']==split]
        if len(subset)<100:raise RuntimeError('Insufficient independent '+split+' data')
        groups[split]=set(r['group'] for r in subset);record_sets[split]=set(r['record'] for r in subset)
    for a,b in [('train','validation'),('train','test'),('validation','test')]:
        assert groups[a].isdisjoint(groups[b]);assert record_sets[a].isdisjoint(record_sets[b])
    train_rows=[r for r in rows if r['split']=='train'];raw=np.asarray([r['x'] for r in train_rows],dtype=np.float32);mean=raw.mean(axis=0);scale=np.maximum(raw.std(axis=0),.05)
    tensors={}
    for split in groups:
        subset=[r for r in rows if r['split']==split];n=Counter((r['record'],r['rally']) for r in subset)
        x=torch.from_numpy((np.asarray([r['x'] for r in subset],dtype=np.float32)-mean)/scale).to(device);y=torch.tensor([r['y'] for r in subset],dtype=torch.float32,device=device);w=torch.tensor([1/n[(r['record'],r['rally'])] for r in subset],dtype=torch.float32,device=device);w=w/w.mean();tensors[split]=(x,y,w)
    size=len(mean);net=nn.Sequential(nn.Linear(size,96),nn.ReLU(),nn.Linear(96,48),nn.ReLU(),nn.Linear(48,24),nn.ReLU(),nn.Linear(24,1)).to(device);optimizer=torch.optim.AdamW(net.parameters(),lr=.001,weight_decay=.005);best=None;best_val=float('inf');best_epoch=0;history=[];start=time.time()
    # Selection uses validation loss only. Test tensors are not evaluated until
    # after the selected checkpoint is frozen.
    for epoch in range(1,81):
        net.train();x,y,w=tensors['train'];order=torch.randperm(len(y))
        for indices in order.split(256):
            optimizer.zero_grad();logits=net(x[indices]).squeeze(-1);loss=(nn.functional.binary_cross_entropy_with_logits(logits,y[indices],reduction='none')*w[indices]).mean();loss.backward();nn.utils.clip_grad_norm_(net.parameters(),5);optimizer.step()
        net.eval()
        with torch.no_grad():
            result={s:metrics(net(tensors[s][0]).squeeze(-1),tensors[s][1],tensors[s][2]) for s in ['train','validation']}
        history.append({'epoch':epoch,**result})
        if result['validation']['bce']<best_val-.0001:best_val=result['validation']['bce'];best=copy.deepcopy(net.state_dict());best_epoch=epoch
        if epoch%5==0:print(json.dumps(history[-1]),flush=True)
        if epoch-best_epoch>=10:break
    net.load_state_dict(best);net.eval();torch.save({'state_dict':{k:v.cpu() for k,v in best.items()},'seed':args.seed,'input_size':size,'mean':torch.from_numpy(mean.copy()),'scale':torch.from_numpy(scale.copy())},out/'checkpoint.pt');layers=[]
    for module in net:
        if isinstance(module,nn.Linear):layers.append({'input':module.in_features,'output':module.out_features,'weights':module.weight.detach().cpu().numpy().reshape(-1).tolist(),'bias':module.bias.detach().cpu().numpy().tolist()})
    exported={'enabled':False,'version':'neural-value-v1-20261110','schema':manifest['schema']['schema'],'rulesFingerprint':args.rules_fingerprint,'mean':mean.tolist(),'scale':scale.tolist(),'layers':layers,'training':{'seed':args.seed,'bestEpoch':best_epoch,'sourceSha256':manifest['sourceSha256'],'datasetSha256':digest(Path(args.dataset)/'samples.jsonl'),'grouping':manifest['grouping']}}
    (out/'model.json').write_text(json.dumps(exported,separators=(',',':')))
    with torch.no_grad():
        evaluation={s:metrics(net(x).squeeze(-1),y,w) for s,(x,y,w) in tensors.items()}
        baseline={s:metrics(torch.zeros_like(y),y,w) for s,(x,y,w) in tensors.items()}
        parity=[]
        for split in tensors:
            subset=[r for r in rows if r['split']==split];indices=np.linspace(0,len(subset)-1,min(12,len(subset)),dtype=int)
            for index in indices:parity.append({'split':split,'features':subset[index]['x'],'probability':float(torch.sigmoid(net(tensors[split][0][int(index):int(index)+1]).squeeze()))})
    report={'architecture':[size,96,48,24,1],'parameterCount':sum(p.numel() for p in net.parameters()),'bestEpoch':best_epoch,'epochs':len(history),'seed':args.seed,'torch':torch.__version__,'numpy':np.__version__,'device':device,'elapsedSeconds':time.time()-start,'sourceSampleCounts':seen,'sampleCounts':{s:len(v[1]) for s,v in tensors.items()},'groupCounts':{s:len(v) for s,v in groups.items()},'recordCounts':{s:len(v) for s,v in record_sets.items()},'metrics':evaluation,'constantBaseline':baseline,'history':history,'modelSha256':digest(out/'model.json')}
    (out/'training-report.json').write_text(json.dumps(report,indent=2));(out/'parity.json').write_text(json.dumps(parity));print(json.dumps({k:v for k,v in report.items() if k!='history'},indent=2))
if __name__=='__main__':main()
