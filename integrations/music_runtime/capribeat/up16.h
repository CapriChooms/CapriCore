/* V86, analysis only, mono float 16000 -> 44100. One owner. */
#ifndef UP16_H
#define UP16_H
#include <stdint.h>
#include <math.h>
typedef struct {float h[441][64];} Table16;
typedef struct {float ring[64];uint64_t received,output,next;unsigned head,phase;int eof;} Up16;
typedef void (*Emit16)(void*,float,uint64_t,uint64_t);
static double i016(double x){
 double term=1,sum=1;
 for(int i=1;i<=40;i++){term*=x*x/(4.*i*i);sum+=term;}
 return sum;
}
static void table16(Table16 *tab){
 for(int p=0;p<441;p++){
  double h[64],sum=0;
  for(int j=0;j<64;j++){
   double x=j-31-p/441.,z=3.141592653589793*15000.*x/16000.;
   h[j]=(z?sin(z)/z:1)*i016(8.6*sqrt(1-x*x/1024.));
   sum+=h[j];
  }
  for(int j=0;j<64;j++)tab->h[p][j]=h[j]/sum;
 }
}
static void reset16(Up16 *s){*s=(Up16){.next=33};}
static int push16(Up16*s,const Table16*tab,const float*x,unsigned n,Emit16 emit,void*ctx){
 if(s->eof||(!x&&n)||!emit||s->received>UINT64_MAX/3-n)return -1;
 for(unsigned i=0;i<n;i++){
  s->ring[s->head]=x[i];s->head=(s->head+1)&63;s->received++;
  while(s->received==s->next){
   double sum=0;const float *h=tab->h[s->phase];
   for(unsigned j=0;j<64;j++)sum+=(double)s->ring[(s->head+j)&63]*h[j];
   emit(ctx,(float)sum,s->output++,s->received);
   s->phase+=160;s->next+=s->phase/441;s->phase%=441;
  }
 }
 return 0;
}
static void finish16(Up16*s){s->eof=1;}
#endif
